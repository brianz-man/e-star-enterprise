/**
 * Daraja only accepts whole-shilling amounts, so the STK push is sent as
 * ceil(total). The callback reports that same integer, so every comparison
 * must be made against the charged amount, not the exact decimal total.
 */
export const chargeAmount = (amount: unknown): number =>
  Math.ceil(Number(amount));

export const isChargeMatch = (paid: unknown, expected: unknown): boolean => {
  if (paid === undefined || paid === null || paid === "") return false;
  const got = Number(paid);
  return Number.isFinite(got) && Math.abs(got - chargeAmount(expected)) < 0.01;
};
