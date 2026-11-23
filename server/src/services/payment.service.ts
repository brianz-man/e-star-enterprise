import type { Payment } from "@prisma/client";
import { prisma } from "../config/db";
import logger from "../utils/logger";
import { isChargeMatch } from "../utils/chargeAmount";

export type SettleOutcome =
  | "SETTLED"
  | "ALREADY_SETTLED"
  | "AMOUNT_MISMATCH"
  | "ORDER_NOT_PENDING";

export interface SettleInput {
  checkoutRequestId: string;
  resultDesc?: string | null;
  receiptNo?: string;
  /** Amount reported by the callback. Ignored when checkAmount is false. */
  paidAmount?: unknown;
  /** false for reconciliation, where Daraja's query returns no amount. */
  checkAmount: boolean;
}

/**
 * Single place where a payment becomes SUCCESS. Callers must already have
 * verified with Daraja that the payment really happened.
 * Conditional updates make this safe to call twice or concurrently.
 */
export const settleSuccessfulPayment = async (
  payment: Payment,
  input: SettleInput,
): Promise<SettleOutcome> => {
  if (input.checkAmount && !isChargeMatch(input.paidAmount, payment.amount)) {
    // Money was verified as received but the figure is unexpected: do NOT
    // mark FAILED (that would hide a real payment). Leave it for a human.
    logger.error(
      { paymentId: payment.id, expected: payment.amount, got: input.paidAmount },
      "Verified M-Pesa payment has unexpected amount - manual review needed",
    );
    await prisma.paymentEvent
      .create({
        data: {
          orderId: payment.orderId,
          eventType: "CALLBACK_AMOUNT_MISMATCH",
          payload: {
            expected: String(payment.amount),
            got: String(input.paidAmount ?? ""),
            checkoutRequestId: input.checkoutRequestId,
          },
        },
      })
      .catch(() => {});
    return "AMOUNT_MISMATCH";
  }

  return prisma.$transaction(async (tx): Promise<SettleOutcome> => {
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: { not: "SUCCESS" } },
      data: {
        status: "SUCCESS",
        checkoutRequestId: input.checkoutRequestId,
        mpesaReceiptNo: input.receiptNo,
        resultCode: "0",
        resultDesc: input.resultDesc ?? "Verified via STK query",
        paidAt: new Date(),
      },
    });
    if (claimed.count === 0) return "ALREADY_SETTLED";

    const confirmed = await tx.order.updateMany({
      where: { id: payment.orderId, status: "PENDING" },
      data: { status: "CONFIRMED" },
    });
    if (confirmed.count === 0) {
      // Paid after the order was cancelled/expired. Never resurrect it:
      // flag for refund or manual fulfilment.
      logger.error(
        { orderId: payment.orderId, paymentId: payment.id },
        "Payment succeeded for an order that is no longer PENDING - reconcile manually",
      );
      await tx.paymentEvent.create({
        data: {
          orderId: payment.orderId,
          eventType: "PAID_ORDER_NOT_PENDING",
          payload: { paymentId: payment.id, checkoutRequestId: input.checkoutRequestId },
        },
      });
      return "ORDER_NOT_PENDING";
    }
    return "SETTLED";
  });
};
