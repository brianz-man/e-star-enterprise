import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../config/db";
import { ApiError } from "../utils/ApiError";

export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

export const authenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer "))
      throw ApiError.unauthorized("No token provided");

    const token = authHeader.split(" ")[1];
    const payload = jwt.verify(token, env.jwt.secret, {
      algorithms: ["HS256"],
    }) as JwtPayload;
    if (!payload?.userId) throw ApiError.unauthorized("Invalid or expired token");

    // Role and account status come from the database, not the token.
    // A demoted or disabled account loses access on the next request.
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, email: true, role: true, isActive: true, isDeleted: true },
    });
    if (!user || !user.isActive || user.isDeleted)
      throw ApiError.unauthorized("Invalid or expired token");

    req.user = { userId: user.id, email: user.email, role: user.role };
    next();
  } catch (err) {
    if (err instanceof jwt.JsonWebTokenError)
      return next(ApiError.unauthorized("Invalid or expired token"));
    next(err);
  }
};

export const requireAdmin = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!["ADMIN", "SUPERADMIN"].includes(req.user.role))
    return next(ApiError.forbidden("Admin access required"));
  next();
};
