import { PrismaClient } from "@prisma/client";
import { env } from "./env";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: env.prismaQueryLog ? ["query", "warn", "error"] : ["error"],
  });

if (env.isDev) globalForPrisma.prisma = prisma;

export const connectDB = async (): Promise<void> => {
  try {
    await prisma.$connect();
    console.log(" PostgreSQL connected via Prisma");
  } catch (error) {
    const raw = error instanceof Error ? error.message : "unknown error";
    const safe = raw.replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted]");
    console.error(" Database connection failed:", safe);
    process.exit(1);
  }
};

export const disconnectDB = async (): Promise<void> => {
  await prisma.$disconnect();
};
