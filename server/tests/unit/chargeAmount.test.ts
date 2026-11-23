import { describe, it, expect } from "vitest";
import { chargeAmount, isChargeMatch } from "../../src/utils/chargeAmount";

describe("chargeAmount", () => {
  it("rounds fractional totals up, matching what STK push charges", () => {
    expect(chargeAmount("1250.30")).toBe(1251);
    expect(chargeAmount(1250)).toBe(1250);
    expect(chargeAmount("5300.00")).toBe(5300);
  });
});

describe("isChargeMatch", () => {
  it("accepts the ceil'd amount Safaricom reports (regression: 1250.30 was marked FAILED)", () => {
    expect(isChargeMatch(1251, "1250.30")).toBe(true);
    expect(isChargeMatch("1251.00", "1250.30")).toBe(true);
  });

  it("rejects any other amount", () => {
    expect(isChargeMatch(1250, "1250.30")).toBe(false);
    expect(isChargeMatch(1, "1250.30")).toBe(false);
  });

  it("rejects missing or non-numeric amounts", () => {
    expect(isChargeMatch(undefined, 100)).toBe(false);
    expect(isChargeMatch(null, 100)).toBe(false);
    expect(isChargeMatch("", 100)).toBe(false);
    expect(isChargeMatch("abc", 100)).toBe(false);
  });
});
