import { Request, Response, NextFunction } from "express";
import { timingSafeEqual } from "crypto";
import { env } from "../config/env";
import logger from "../utils/logger";

const safeEqual = (given: string, expected: string): boolean => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
};

/**
 * Safaricom does not sign STK callbacks. A shared secret on the callback URL
 * is what stops someone else from posting a fake payment result.
 * Production refuses to boot without MPESA_CALLBACK_TOKEN.
 */
export const mpesaCallbackGuard = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const expected = env.mpesa.callbackToken;
  if (!expected) {
    if (env.isProd) {
      res.status(403).json({ ResultCode: 1, ResultDesc: "Forbidden" });
      return;
    }
    next();
    return;
  }

  const given = typeof req.query.token === "string" ? req.query.token : "";
  if (!given || !safeEqual(given, expected)) {
    logger.warn({ path: req.path }, "M-Pesa callback rejected: invalid token");
    res.status(403).json({ ResultCode: 1, ResultDesc: "Forbidden" });
    return;
  }

  next();
};
