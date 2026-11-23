import { Request, Response } from "express";
import { prisma } from "../config/db";
import { asyncHandler } from "../utils/asyncHandler";
import { ApiError } from "../utils/ApiError";
import { generateOrderNumber } from "../utils/generateOrderNumber";
import { CreateOrderInput } from "../validators/order.validator";
import { Prisma } from "@prisma/client";

export const createOrder = asyncHandler(async (req: Request, res: Response) => {
  const { deliveryAddress, notes, addressId } = req.body as CreateOrderInput;

  const cart = await prisma.cart.findUnique({
    where: { userId: req.user!.userId },
    include: { items: { include: { product: true } } },
  });

  if (!cart || cart.items.length === 0)
    throw ApiError.badRequest("Cart is empty", "EMPTY_CART");

  // Validate stock for all items
  for (const item of cart.items) {
    if (!item.product.isActive || item.product.isDeleted)
      throw ApiError.badRequest(
        `Product "${item.product.name}" is no longer available`,
      );
    if (item.product.stockQty < item.quantity)
      throw ApiError.badRequest(
        `Insufficient stock for "${item.product.name}". Available: ${item.product.stockQty}`,
      );
  }

  // Use Prisma.Decimal throughout to avoid floating-point errors
  const subtotalDecimal = cart.items.reduce((sum, item) => {
    return sum.add(new Prisma.Decimal(item.product.price).mul(item.quantity));
  }, new Prisma.Decimal(0));

  const deliveryFeeDecimal = subtotalDecimal.gte(5000)
    ? new Prisma.Decimal(0)
    : new Prisma.Decimal(300);

  const totalAmountDecimal = subtotalDecimal.add(deliveryFeeDecimal);

  const order = await createOrderWithRetry(async (orderNumber) => {
    return prisma.$transaction(async (tx) => {
      // Reserve stock with a guarded decrement. The WHERE clause takes the
      // row lock and re-checks stock in one statement, so concurrent orders
      // cannot both succeed and drive stockQty negative. Any failure throws
      // and rolls back every earlier decrement in this transaction.
      for (const item of cart.items) {
        const reserved = await tx.product.updateMany({
          where: {
            id: item.productId,
            isActive: true,
            isDeleted: false,
            stockQty: { gte: item.quantity },
          },
          data: { stockQty: { decrement: item.quantity } },
        });
        if (reserved.count !== 1)
          throw ApiError.badRequest(
            `Insufficient stock for "${item.product.name}". Please review your cart.`,
            "INSUFFICIENT_STOCK",
          );
      }

      const newOrder = await tx.order.create({
        data: {
          orderNumber,
          userId: req.user!.userId,
          addressId: addressId || null,
          deliveryAddress,
          subtotal: subtotalDecimal,
          deliveryFee: deliveryFeeDecimal,
          totalAmount: totalAmountDecimal,
          notes,
          items: {
            create: cart.items.map((i) => ({
              productId: i.productId,
              name: i.product.name,
              sku: i.product.sku,
              quantity: i.quantity,
              price: i.product.price,
              total: new Prisma.Decimal(i.product.price).mul(i.quantity),
            })),
          },
        },
        include: { items: true },
      });

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

      return newOrder;
    });
  });

  res.status(201).json({ success: true, data: order });
});

/**
 * Runs `attempt` with a freshly generated order number, retrying a small,
 * bounded number of times if it fails specifically because the order number
 * collided with an existing one (Prisma P2002 on the unique orderNumber
 * column). Any other error propagates immediately without retrying.
 */
async function createOrderWithRetry<T>(
  attempt: (orderNumber: string) => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await attempt(generateOrderNumber());
    } catch (err) {
      const isOrderNumberCollision =
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002" &&
        (err.meta?.target as string[] | undefined)?.includes("orderNumber");
      if (!isOrderNumberCollision || i === maxAttempts - 1) throw err;
    }
  }
  // Unreachable, but keeps TypeScript satisfied
  throw new Error("Failed to generate a unique order number");
}

export const getMyOrders = asyncHandler(async (req: Request, res: Response) => {
  const orders = await prisma.order.findMany({
    where: { userId: req.user!.userId, isDeleted: false },
    include: { items: true, payment: true },
    orderBy: { createdAt: "desc" },
  });
  res.json({ success: true, data: orders });
});

export const getOrderById = asyncHandler(
  async (req: Request, res: Response) => {
    const order = await prisma.order.findFirst({
      where: {
        id: String(req.params.id),
        userId: req.user!.userId,
        isDeleted: false,
      },
      include: {
        items: {
          include: {
            product: {
              include: { images: { where: { isPrimary: true }, take: 1 } },
            },
          },
        },
        payment: true,
      },
    });
    if (!order) throw ApiError.notFound("Order not found", "ORDER_NOT_FOUND");
    res.json({ success: true, data: order });
  },
);
