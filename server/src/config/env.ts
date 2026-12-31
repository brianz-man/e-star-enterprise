import dotenv from "dotenv";
import { optionalProviderConfig } from "./optionalProvider";
dotenv.config();

const required = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required env var: ${key}`);
  return value;
};

const isProduction = process.env.NODE_ENV === "production";
const cloudinaryConfig = optionalProviderConfig("Cloudinary", [
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
]);
const mpesaConfig = optionalProviderConfig("M-Pesa", [
  "MPESA_CONSUMER_KEY",
  "MPESA_CONSUMER_SECRET",
  "MPESA_SHORTCODE",
  "MPESA_PASSKEY",
]);

const cookieSameSite = (): "strict" | "lax" | "none" => {
  const value = process.env.COOKIE_SAME_SITE || (isProduction ? "none" : "strict");
  if (value !== "strict" && value !== "lax" && value !== "none")
    throw new Error("COOKIE_SAME_SITE must be strict, lax, or none");
  return value;
};

const looksWeak = (value: string): boolean =>
  value.length < 32 || /change-me|placeholder|example|password|secret123/i.test(value);

/** Fail closed before the process accepts traffic with guessable secrets. */
const assertProductionSecrets = (): void => {
  if (!isProduction) return;
  const jwtSecret = required("JWT_SECRET");
  const refreshSecret = required("JWT_REFRESH_SECRET");
  if (looksWeak(jwtSecret) || looksWeak(refreshSecret)) {
    throw new Error("JWT secrets must be random and at least 32 characters in production");
  }
  if (jwtSecret === refreshSecret) {
    throw new Error("JWT_SECRET and JWT_REFRESH_SECRET must be different");
  }
  const rounds = parseInt(process.env.BCRYPT_ROUNDS || "12", 10);
  if (!Number.isInteger(rounds) || rounds < 12) {
    throw new Error("BCRYPT_ROUNDS must be at least 12 in production");
  }
  if (process.env.PRISMA_QUERY_LOG === "true") {
    throw new Error("PRISMA_QUERY_LOG must be off in production");
  }
  if ((process.env.DATABASE_URL || "").includes("localhost")) {
    throw new Error("DATABASE_URL must not point at localhost in production");
  }
};

assertProductionSecrets();

/** In production, enabled M-Pesa callbacks require a strong shared token. */
const callbackToken = (mpesaEnabled: boolean): string => {
  if (!mpesaEnabled) return "";
  if (!isProduction) return process.env.MPESA_CALLBACK_TOKEN || "";
  const token = required("MPESA_CALLBACK_TOKEN");
  if (token.length < 24)
    throw new Error("MPESA_CALLBACK_TOKEN must be at least 24 characters in production");
  return token;
};

export const env = {
  port: parseInt(process.env.PORT || "5000", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  clientUrl: (process.env.CLIENT_URL || "http://localhost:5173").split(",").map(url => url.trim()),
  isDev: process.env.NODE_ENV !== "production",
  isProd: process.env.NODE_ENV === "production",
  /** Query logs include bound values. Off unless explicitly enabled outside production. */
  prismaQueryLog: !isProduction && process.env.PRISMA_QUERY_LOG === "true",

  jwt: {
    secret: required("JWT_SECRET"),
    refreshSecret: required("JWT_REFRESH_SECRET"),
    expiresIn: process.env.JWT_EXPIRES_IN || "15m",
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || "7d",
    refreshTtlMs: parseInt(process.env.JWT_REFRESH_TTL_MS || "604800000", 10), // 7 days in milliseconds
  },

  cookie: {
    httpOnly: true,
    secure: isProduction || cookieSameSite() === "none",
    sameSite: cookieSameSite(),
    path: "/",
    maxAge: parseInt(process.env.JWT_REFRESH_TTL_MS || "604800000", 10),
  },

  bcryptRounds: Math.max(
    isProduction ? 12 : 1,
    parseInt(process.env.BCRYPT_ROUNDS || "12", 10) || 12,
  ),

  cloudinary: {
    enabled: cloudinaryConfig.enabled,
    cloudName: cloudinaryConfig.values.CLOUDINARY_CLOUD_NAME,
    apiKey: cloudinaryConfig.values.CLOUDINARY_API_KEY,
    apiSecret: cloudinaryConfig.values.CLOUDINARY_API_SECRET,
  },

  mpesa: {
    enabled: mpesaConfig.enabled,
    consumerKey: mpesaConfig.values.MPESA_CONSUMER_KEY,
    consumerSecret: mpesaConfig.values.MPESA_CONSUMER_SECRET,
    shortcode: mpesaConfig.values.MPESA_SHORTCODE,
    passkey: mpesaConfig.values.MPESA_PASSKEY,
    env: (process.env.MPESA_ENV || "sandbox") as "sandbox" | "production",
    apiBaseUrl: mpesaConfig.enabled
      ? required("API_BASE_URL")
      : process.env.API_BASE_URL || "",
    callbackToken: callbackToken(mpesaConfig.enabled),
    callbackIps: (process.env.MPESA_CALLBACK_IPS || "")
      .split(",")
      .map((ip) => ip.trim())
      .filter(Boolean),
  },

  jobs: {
    reconcilerEnabled: process.env.RECONCILER_ENABLED !== "false",
    orderExpiryMinutes: parseInt(process.env.ORDER_EXPIRY_MINUTES || "30", 10),
  },

  africasTalking: {
    apiKey: process.env.AT_API_KEY || "",
    username: process.env.AT_USERNAME || "",
    senderId: process.env.AT_SENDER_ID || "E-STAR",
  },

  resend: {
    apiKey: process.env.RESEND_API_KEY || "",
    emailFrom: process.env.EMAIL_FROM || "orders@e-star.co.ke",
  },
};
