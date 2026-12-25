/** Small readers for rachetari.json values `rachetari run` takes. */

import { DEFAULT_ROLE_MODELS } from "@arynbht/rachetari-runner";

/**
 * rachetari.json `models.roles`, without a reviewer that is only the kit's default:
 * `/setup` writes one into every repo, and a named reviewer turns off the lighter one a
 * small diff gets. The owner keeps the default for every diff by listing
 * `models.roles.reviewer` in `userOwned`.
 */
export function chosenRoles(
  roles: Record<string, unknown>,
  userOwned: unknown,
): Record<string, unknown> {
  const r = roles.reviewer as { model?: unknown; effort?: unknown } | undefined;
  const kit = DEFAULT_ROLE_MODELS.reviewer;
  const owned =
    Array.isArray(userOwned) && userOwned.includes("models.roles.reviewer");
  if (owned || r?.model !== kit.model || r.effort !== kit.effort) return roles;
  const rest = { ...roles };
  delete rest.reviewer;
  return rest;
}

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

/** rachetari.json `commands`, refused when `screenshots` isn't a list of strings. */
export function checkScreenshots(path: string, commands: object): object {
  const v = (commands as { screenshots?: unknown }).screenshots;
  const isArgv = Array.isArray(v) && v.every((a) => typeof a === "string");
  if (v !== undefined && !isArgv)
    throw new Error(`${path}: commands.screenshots must be a list of strings`);
  return commands;
}
