import { describe, expect, it } from "vitest";
import { optionalProviderConfig } from "../../src/config/optionalProvider";
import { env } from "../../src/config/env";
import { uploadProductImage } from "../../src/services/cloudinary.service";
import { assertMpesaEnabled } from "../../src/services/mpesa.service";
import { ApiError } from "../../src/utils/ApiError";

describe("optionalProviderConfig", () => {
  it("disables a provider when none of its credentials are set", () => {
    const config = optionalProviderConfig(
      "Cloudinary",
      ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"],
      {},
    );

    expect(config.enabled).toBe(false);
    expect(Object.values(config.values)).toEqual(["", "", ""]);
  });

  it("enables a provider when all credentials are set", () => {
    const config = optionalProviderConfig(
      "M-Pesa",
      ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET"],
      {
        MPESA_CONSUMER_KEY: "key",
        MPESA_CONSUMER_SECRET: "secret",
      },
    );

    expect(config.enabled).toBe(true);
  });

  it("fails clearly when a provider has only some credentials", () => {
    expect(() =>
      optionalProviderConfig(
        "M-Pesa",
        ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET"],
        { MPESA_CONSUMER_KEY: "key" },
      ),
    ).toThrow(/M-Pesa configuration is incomplete.*MPESA_CONSUMER_SECRET/);
  });

  it("keeps the app running with both providers disabled", () => {
    expect(env.cloudinary.enabled).toBe(false);
    expect(env.mpesa.enabled).toBe(false);
  });

  it("returns an explicit unavailable error when a disabled provider is used", async () => {
    expect(() => assertMpesaEnabled()).toThrow(
      expect.objectContaining({
        statusCode: 503,
        code: "PAYMENT_PROVIDER_UNAVAILABLE",
      }),
    );
    await expect(uploadProductImage("unused", "sku")).rejects.toMatchObject({
      statusCode: 503,
      code: "IMAGE_STORAGE_UNAVAILABLE",
    } satisfies Partial<ApiError>);
  });
});
