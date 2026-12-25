/** Small readers for rachetari.json values `rachetari run` takes. */

/** rachetari.json `budget.cardUsd` (refit 4.19): absent, or dollars above 0. */
export function cardBudget(
  path: string,
  budget: unknown,
): { budget?: { cardUsd: number } } {
  if (budget === undefined) return {};
  const usd = (budget as { cardUsd?: unknown } | null)?.cardUsd;
  if (usd === undefined) return {};
  if (typeof usd !== "number" || !(usd > 0))
    throw new Error(`${path}: budget.cardUsd must be a dollar amount above 0`);
  return { budget: { cardUsd: usd } };
}

/** A plausible git branch name: no spaces, no leading `-`, no `..`. */
export function isBranchName(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^[A-Za-z0-9._/-]+$/.test(v) &&
    !v.startsWith("-") &&
    !v.includes("..")
  );
}

/** An optional rachetari.json choice: absent is fine, anything outside `allowed` refuses. */
export function oneOf<K extends string, V extends string>(
  path: string,
  j: Record<string, unknown>,
  key: K,
  allowed: readonly V[],
): Partial<Record<K, V>> {
  const v = j[key];
  if (v === undefined) return {};
  if (typeof v !== "string" || !allowed.includes(v as V))
    throw new Error(
      `${path}: ${key} must be ${allowed.map((a) => `"${a}"`).join(" or ")}`,
    );
  return { [key]: v } as Partial<Record<K, V>>;
}
