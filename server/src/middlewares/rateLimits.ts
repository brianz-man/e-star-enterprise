import rateLimit from "express-rate-limit";

const message = (error: string) => ({
  success: false,
  error,
});

const shared = {
  standardHeaders: true,
  legacyHeaders: false,
};

/** Broad ceiling for normal browsing. Credential and payment routes are tighter. */
export const globalLimiter = rateLimit({
  ...shared,
  windowMs: 15 * 60 * 1000,
  max: 600,
  skip: (req) => req.path === "/health" || req.path === "/ready",
  message: message("Too many requests, please try again later."),
});

export const authLimiter = rateLimit({
  ...shared,
  windowMs: 15 * 60 * 1000,
  max: 40,
  message: message("Too many auth attempts, please try again later."),
});

/** Login, register, and password reset. Stops guessing and email bombing. */
export const credentialLimiter = rateLimit({
  ...shared,
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: message("Too many attempts, please try again later."),
});

export const paymentLimiter = rateLimit({
  ...shared,
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: message("Too many payment attempts, please try again later."),
});
