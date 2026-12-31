import { Request, Response } from "express";
import { prisma } from "../config/db";
import { asyncHandler } from "../utils/asyncHandler";
import { ApiError } from "../utils/ApiError";
import { Prisma } from "@prisma/client";
import logger from "../utils/logger";
import { assertMpesaEnabled, initiateSTKPush } from "../services/mpesa.service";
import { settleSuccessfulPayment } from "../services/payment.service";
import { formatPhone } from "../utils/formatPhone";
import { MpesaInitiateInput } from "../validators/order.validator";

/** A payment prompt younger than this is assumed to still be open on the customer's phone. */
const STK_PENDING_WINDOW_MS = 2 * 60 * 1000;

const pendingError = () =>
  ApiError.conflict(
    "A payment prompt is already open on your phone. Complete it or wait a moment before retrying.",
    "PAYMENT_PENDING",
  );

export const initiateMpesa = asyncHandler(
  async (req: Request, res: Response) => {
    assertMpesaEnabled();
    const { orderId, phone } = req.body as MpesaInitiateInput;

    const order = await prisma.order.findFirst({
      where: { id: orderId, userId: req.user!.userId, isDeleted: false },
    });
    if (!order) throw ApiError.notFound("Order not found");
    if (order.status === "DELIVERED")
      throw ApiError.badRequest("Order already completed");

    const existingPayment = await prisma.payment.findUnique({
      where: { orderId },
    });

    // Idempotency guard: don't process already-paid orders
    if (existingPayment?.status === "SUCCESS")
      throw ApiError.badRequest("Order already paid", "ALREADY_PAID");

    let normalizedPhone: string;
    try {
      normalizedPhone = formatPhone(phone);
    } catch {
      throw ApiError.badRequest("Enter a valid Kenyan phone number", "INVALID_PHONE");
    }

    // Claim the payment slot BEFORE calling Daraja so two concurrent requests
    // cannot both fire an STK push (the loser's callback would be orphaned).
    let paymentId: string;
    if (existingPayment) {
      const claim = await prisma.payment.updateMany({
        where: {
          id: existingPayment.id,
          status: { not: "SUCCESS" },
          OR: [
            { status: { not: "PENDING" } },
            { updatedAt: { lt: new Date(Date.now() - STK_PENDING_WINDOW_MS) } },
          ],
        },
        data: { status: "PENDING", phone: normalizedPhone },
      });
      if (claim.count !== 1) throw pendingError();
      paymentId = existingPayment.id;
    } else {
      try {
        const created = await prisma.payment.create({
          data: {
            orderId,
            amount: order.totalAmount,
            phone: normalizedPhone,
            status: "PENDING",
          },
        });
        paymentId = created.id;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === "P2002"
        )
          throw pendingError();
        throw err;
      }
    }

    let result;
    try {
      result = await initiateSTKPush({
        phone: normalizedPhone,
        amount: Number(order.totalAmount),
        orderNumber: order.orderNumber,
        orderId: order.id,
      });
    } catch (err) {
      // Release the slot so the customer can retry immediately.
      await prisma.payment
        .update({
          where: { id: paymentId },
          data: { status: "FAILED", resultDesc: "STK push could not be initiated" },
        })
        .catch(() => {});
      throw err;
    }

    await prisma.payment.update({
      where: { id: paymentId },
      data: {
        checkoutRequestId: result.checkoutRequestId,
        merchantRequestId: result.merchantRequestId,
      },
    });

    // Audit log: STK push initiated. The callback handler also uses these
    // events to trace a callback back to an attempt that a retry superseded.
    await prisma.paymentEvent.create({
      data: {
        orderId,
        eventType: "STK_PUSH_INITIATED",
        payload: {
          checkoutRequestId: result.checkoutRequestId,
          merchantRequestId: result.merchantRequestId,
          phone: normalizedPhone,
          amount: Number(order.totalAmount),
        },
      },
    });

    res.json({
      success: true,
      message: result.customerMessage,
      data: { checkoutRequestId: result.checkoutRequestId },
    });
  },
);

export const mpesaCallback = asyncHandler(
  async (req: Request, res: Response) => {
    const callback = req.body?.Body?.stkCallback;
    const checkoutRequestId: unknown = callback?.CheckoutRequestID;
    if (!callback || typeof checkoutRequestId !== "string" || !checkoutRequestId) {
      res.json({ ResultCode: 1, ResultDesc: "Invalid payload" });
      return;
    }
    const { ResultCode, ResultDesc, CallbackMetadata } = callback;
    const accepted = () => res.json({ ResultCode: 0, ResultDesc: "Accepted" });

    let payment = await prisma.payment.findFirst({ where: { checkoutRequestId } });

    if (!payment) {
      // Possibly an earlier STK attempt whose checkoutRequestId a retry overwrote.
      // Look up the original STK_PUSH_INITIATED event to find the order.
      const initiated = await prisma.paymentEvent.findFirst({
        where: {
          eventType: "STK_PUSH_INITIATED",
          payload: { path: ["checkoutRequestId"], equals: checkoutRequestId },
        },
        select: { orderId: true },
      });
      if (initiated)
        payment = await prisma.payment.findUnique({
          where: { orderId: initiated.orderId },
        });
      if (!payment) {
        logger.warn({ checkoutRequestId }, "M-Pesa callback for unknown checkoutRequestId");
        accepted();
        return;
      }
    }

    // Audit log every callback for dispute resolution (non-blocking)
    await prisma.paymentEvent
      .create({
        data: {
          orderId: payment.orderId,
          eventType: "CALLBACK_RECEIVED",
          payload: req.body,
        },
      })
      .catch(() => {});

    // Idempotency: skip if already settled
    if (payment.status === "SUCCESS") {
      accepted();
      return;
    }

    if (Number(ResultCode) === 0) {
      const meta: Array<{ Name: string; Value: string | number }> =
        CallbackMetadata?.Item || [];
      const receiptNo = meta.find((m) => m.Name === "MpesaReceiptNumber")
        ?.Value as string | undefined;
      const paidAmount = meta.find((m) => m.Name === "Amount")?.Value;

      // Delegate to the shared settlement service — single place for amount
      // validation, idempotent updateMany, ORDER_NOT_PENDING detection,
      // and the payment→order transaction.
      await settleSuccessfulPayment(payment, {
        checkoutRequestId,
        resultDesc: ResultDesc,
        receiptNo,
        paidAmount,
        checkAmount: true,
      });
    } else {
      await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: "FAILED",
          resultCode: String(ResultCode),
          resultDesc: ResultDesc,
        },
      });
    }

    accepted();
  },
);

export const getPaymentStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const order = await prisma.order.findFirst({
      where: {
        id: String(req.params.orderId),
        userId: req.user!.userId,
        isDeleted: false,
      },
      include: {
        payment: true,
      },
    });

    if (!order) throw ApiError.notFound("Order not found", "ORDER_NOT_FOUND");

    // payment is now Payment | null (one-to-one) — no more array indexing
    const payment = order.payment ?? null;

    res.json({
      success: true,
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        orderStatus: order.status,
        payment: payment
          ? {
              status: payment.status,
              amount: payment.amount,
              mpesaReceiptNo: payment.mpesaReceiptNo ?? null,
              paidAt: payment.paidAt ?? null,
            }
          : null,
      },
    });
  },
);
