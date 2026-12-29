import { describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

vi.mock("../../src/config/env", () => ({
  env: {
    isProd: true,
    mpesa: { callbackToken: "test-callback-token" },
  },
}));

import { mpesaCallbackGuard } from "../../src/middlewares/mpesaCallbackGuard";

const makeRequest = (token?: string): Request =>
  ({
    path: "/api/v1/payments/mpesa/callback",
    query: token ? { token } : {},
  }) as Request;

const makeResponse = () => {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  } as unknown as Response;
  vi.mocked(res.status).mockReturnValue(res);
  vi.mocked(res.json).mockReturnValue(res);
  return res;
};

describe("mpesaCallbackGuard", () => {
  it("allows callbacks with the configured token", () => {
    const next = vi.fn() as NextFunction;

    mpesaCallbackGuard(makeRequest("test-callback-token"), makeResponse(), next);

    expect(next).toHaveBeenCalledOnce();
    expect(next).toHaveBeenCalledWith();
  });

  it.each([undefined, "wrong-token"])("rejects an invalid callback token", (token) => {
    const res = makeResponse();
    const next = vi.fn() as NextFunction;

    mpesaCallbackGuard(makeRequest(token), res, next);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      ResultCode: 1,
      ResultDesc: "Forbidden",
    });
    expect(next).not.toHaveBeenCalled();
  });
});
