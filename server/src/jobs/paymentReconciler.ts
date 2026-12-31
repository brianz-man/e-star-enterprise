import { prisma } from "../config/db";
import { env } from "../config/env";
import logger from "../utils/logger";
import { queryStkStatus } from "../services/mpesa.service";
import { settleSuccessfulPayment } from "../services/payment.service";

const SWEEP_INTERVAL_MS = 5 * 60 * 1000;
/** Give the normal callback a head start before we go asking Daraja. */
const MIN_PAYMENT_AGE_MS = 3 * 60 * 1000;
/** Daraja's query is only reliable for a short while after the prompt. */
const MAX_PAYMENT_AGE_MS = 2 * 60 * 60 * 1000;
const BATCH = 20;

/** PENDING payments with no verdict yet: ask Daraja and settle or fail them. */
const reconcilePendingPayments = async (): Promise<void> => {
  if (!env.mpesa.enabled) return;

  const now = Date.now();
  const payments = await prisma.payment.findMany({
    where: {
      status: "PENDING",
      checkoutRequestId: { not: null },
      updatedAt: {
        lt: new Date(now - MIN_PAYMENT_AGE_MS),
        gt: new Date(now - MAX_PAYMENT_AGE_MS),
      },
      order: { isDeleted: false },
    },
    orderBy: { updatedAt: "asc" },
    take: BATCH,
  });

  for (const payment of payments) {
    const checkoutRequestId = payment.checkoutRequestId!;
    const verdict = await queryStkStatus(checkoutRequestId);

    if (verdict === "PAID") {
      const outcome = await settleSuccessfulPayment(payment, {
        checkoutRequestId,
        checkAmount: false,
      });
      logger.info({ paymentId: payment.id, outcome }, "Reconciler settled payment");
    } else if (verdict === "NOT_PAID") {
      await prisma.payment.updateMany({
        where: { id: payment.id, status: "PENDING" },
        data: { status: "FAILED", resultDesc: "STK query: payment not completed" },
      });
    }
    // UNKNOWN: try again next sweep.
  }
};

/**
 * Cancel PENDING orders nobody is going to pay for and give their stock back.
 * Payments still inside the reconcile window are left alone, so a late
 * success can still be matched to its order.
 */
const expireStaleOrders = async (): Promise<void> => {
  const now = Date.now();
  const orders = await prisma.order.findMany({
    where: {
      status: "PENDING",
      isDeleted: false,
      createdAt: { lt: new Date(now - env.jobs.orderExpiryMinutes * 60_000) },
      OR: [
        { payment: { is: null } },
        { payment: { is: { status: "FAILED" } } },
        {
          payment: {
            is: {
              status: "PENDING",
              updatedAt: { lt: new Date(now - MAX_PAYMENT_AGE_MS) },
            },
          },
        },
      ],
    },
    include: { items: true },
    take: 50,
  });

  for (const order of orders) {
    await prisma.$transaction(async (tx) => {
      // Conditional update: only the caller that wins this restores stock.
      const cancelled = await tx.order.updateMany({
        where: { id: order.id, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
      if (cancelled.count !== 1) return;

      for (const item of order.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stockQty: { increment: item.quantity } },
        });
      }
      await tx.payment.updateMany({
        where: { orderId: order.id, status: "PENDING" },
        data: { status: "FAILED", resultDesc: "Order expired unpaid" },
      });
      await tx.paymentEvent.create({
        data: {
          orderId: order.id,
          eventType: "ORDER_EXPIRED",
          payload: { orderNumber: order.orderNumber },
        },
      });
    });
    logger.info({ orderId: order.id }, "Expired unpaid order, stock restored");
  }
};

let timer: NodeJS.Timeout | null = null;
let running = false;

const sweep = async (): Promise<void> => {
  if (running) return;
  running = true;
  try {
    await reconcilePendingPayments();
    await expireStaleOrders();
  } catch (err) {
    logger.error({ err }, "Payment reconciler sweep failed");
  } finally {
    running = false;
  }
};

export const startPaymentReconciler = (): void => {
  if (timer) return;
  timer = setInterval(sweep, SWEEP_INTERVAL_MS);
  timer.unref();
  setTimeout(sweep, 30_000).unref();
  logger.info("Payment reconciler started");
};

export const stopPaymentReconciler = (): void => {
  if (timer) clearInterval(timer);
  timer = null;
};
