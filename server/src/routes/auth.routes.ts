import { Router } from "express";
import {
  register,
  login,
  refresh,
  logout,
  getMe,
  sendVerificationEmail_handler,
  verifyEmail,
  forgotPassword,
  resetPassword,
} from "../controllers/auth.controller";
import { validate } from "../middlewares/validate";
import { authenticate } from "../middlewares/auth.middleware";
import { credentialLimiter } from "../middlewares/rateLimits";
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "../validators/auth.validator";

const router = Router();

router.post("/register", credentialLimiter, validate(registerSchema), register);
router.post("/login", credentialLimiter, validate(loginSchema), login);
router.post("/refresh", credentialLimiter, refresh);
router.post("/logout", logout);
router.get("/me", authenticate, getMe);
router.post("/send-verification", authenticate, sendVerificationEmail_handler);
router.post("/verify-email", credentialLimiter, validate(verifyEmailSchema), verifyEmail);
router.post("/forgot-password", credentialLimiter, validate(forgotPasswordSchema), forgotPassword);
router.post("/reset-password", credentialLimiter, validate(resetPasswordSchema), resetPassword);

export default router;

