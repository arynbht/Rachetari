/** Small readers for rachetari.json values `rachetari run` takes. */

import {
  agentEnvProblems,
  type CardRunInput,
  DEFAULT_ROLE_MODELS,
} from "@arynbht/rachetari-runner";

/**
 * rachetari.json `models.roles`, without a reviewer that is only the kit's default:
 * `/setup` writes one into every repo, and a named reviewer turns off the lighter one a
 * small diff gets. The owner keeps the default for every diff by listing
 * `models.roles.reviewer` in `userOwned`.
 */
function chosenRoles(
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
function cardBudget(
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
function oneOf<K extends string, V extends string>(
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
function checkScreenshots(path: string, commands: object): object {
  const v = (commands as { screenshots?: unknown }).screenshots;
  const isArgv = Array.isArray(v) && v.every((a) => typeof a === "string");
  if (v !== undefined && !isArgv)
    throw new Error(`${path}: commands.screenshots must be a list of strings`);
  return commands;
}

/** rachetari.json as a run needs it; throws a message that names the file. */
export async function loadConfig(
  fs: { readText(path: string): Promise<string> },
  path: string,
): Promise<CardRunInput["config"]> {
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readText(path));
  } catch (e) {
    throw new Error(`cannot read ${path}: ${(e as Error).message}`);
  }
  const j = raw as Record<string, unknown> | null;
  if (
    !j ||
    typeof j !== "object" ||
    typeof j.riskPaths !== "object" ||
    !j.riskPaths
  )
    throw new Error(`${path} has no riskPaths`);
  const models = j.models as { roles?: Record<string, unknown> } | undefined;
  const integration = j.integration;
  if (integration !== undefined && !isBranchName(integration))
    throw new Error(
      `${path}: integration must be a branch name, such as "develop" or "main"`,
    );
  const envProblems = agentEnvProblems(j.agentEnv);
  if (envProblems.length > 0)
    throw new Error(`${path}: ${envProblems.join("; ")}`);
  return {
    riskPaths: j.riskPaths as Record<string, string[]>,
    ...(typeof integration === "string" ? { integration } : {}),
    ...(j.agentEnv !== undefined
      ? { agentEnv: { pass: (j.agentEnv as { pass: string[] }).pass } }
      : {}),
    ...(models && typeof models === "object" && models.roles
      ? { models: { roles: chosenRoles(models.roles, j.userOwned) as never } }
      : {}),
    ...cardBudget(path, j.budget),
    ...(j.commands && typeof j.commands === "object"
      ? { commands: checkScreenshots(path, j.commands) as never }
      : {}),
    ...(j.agentPermissions && typeof j.agentPermissions === "object"
      ? { agentPermissions: j.agentPermissions as never }
      : {}),
    ...oneOf(path, j, "deliver", ["merge", "pr"] as const),
    ...oneOf(path, j, "review", ["end", "per-card"] as const),
  };
}
