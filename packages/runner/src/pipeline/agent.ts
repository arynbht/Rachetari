import { buildAgentEnv } from "../preflight/agent-env.js";
import {
  permissionArgs,
  resolvePermissions,
  type AgentPermissionsConfig,
} from "./permissions.js";
import type {
  AgentKind,
  AgentResult,
  CheckCommands,
  ProcessRunner,
  Role,
  RoleModel,
  TokenUsage,
} from "./types.js";

/** Matches the CLI's usage-limit wording (subscription caps), also rate limits. */
const USAGE_LIMIT =
  /usage limit|limit reached|rate limit|out of (extra )?usage|too many requests|429/i;

export const DEFAULT_ROLE_MODELS: Record<Role, RoleModel> = {
  builder: { model: "sonnet", effort: "medium" },
  reviewer: { model: "opus", effort: "high" },
};

export interface InvokeOptions {
  role: Role;
  cwd: string;
  /** Role file text (instructions), frontmatter allowed. */
  roleText: string;
  /** Ids and paths, never code or diffs; the only file text is the card's skills. */
  brief: string;
  roleModel: RoleModel;
  maxTurns: number;
  /** Dollars this agent may spend; `claude` stops it there. No cap when absent. */
  maxBudgetUsd?: number | undefined;
  timeoutMs: number;
  env: Readonly<Record<string, string | undefined>>;
  /** rachetari.json `agentPermissions`; defaults apply when absent. */
  permissions?: AgentPermissionsConfig;
  commands?: Partial<CheckCommands> | undefined;
  /** rachetari.json `agentEnv.pass`: test-scoped variables the agent gets (agent-env.ts). */
  envPass?: readonly string[] | undefined;
  now(): number;
  proc: ProcessRunner;
  bin?: string;
}

export const stripFrontmatter = (t: string) =>
  t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim();

/** Argument list for one `claude -p` run. The brief goes on stdin. */
export function buildClaudeArgs(o: {
  roleModel: RoleModel;
  maxTurns: number;
  maxBudgetUsd?: number | undefined;
  roleText: string;
  /** Default `builder`. */
  role?: Role;
  permissions?: AgentPermissionsConfig;
  /** The repo's check commands, which the agent may run. */
  commands?: Partial<CheckCommands> | undefined;
}): string[] {
  return [
    "-p",
    "--output-format",
    "json",
    "--max-turns",
    String(o.maxTurns),
    ...(o.maxBudgetUsd !== undefined
      ? ["--max-budget-usd", o.maxBudgetUsd.toFixed(2)]
      : []),
    "--model",
    o.roleModel.model,
    "--effort",
    o.roleModel.effort,
    "--append-system-prompt",
    stripFrontmatter(o.roleText),
    ...permissionArgs(
      resolvePermissions(o.role ?? "builder", o.permissions, o.commands),
    ),
  ];
}

const num = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : 0;

function tokensOf(usage: unknown): TokenUsage {
  const u = (usage ?? {}) as Record<string, unknown>;
  return {
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    cacheCreation: num(u.cache_creation_input_tokens),
  };
}

const zero: TokenUsage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheCreation: 0,
};

/** Reads the JSON `claude -p --output-format json` printed. Pure. */
export function parseClaudeResult(
  role: Role,
  stdout: string,
  stderr: string,
  code: number,
  durationMs: number,
): AgentResult {
  const base = {
    role,
    costUsd: 0,
    tokens: zero,
    turns: 0,
    durationMs,
    text: "",
  };
  let json: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = JSON.parse(stdout.trim());
    // Some versions print an array of events; the result is the last object.
    const last = Array.isArray(parsed) ? parsed[parsed.length - 1] : parsed;
    if (last && typeof last === "object")
      json = last as Record<string, unknown>;
  } catch {
    json = undefined;
  }
  if (!json) {
    const kind: AgentKind = USAGE_LIMIT.test(stderr + stdout)
      ? "usage-limit"
      : "unparseable";
    return { ...base, kind, error: (stderr || stdout).trim().slice(0, 300) };
  }
  const text = typeof json.result === "string" ? json.result : "";
  const withCost = {
    ...base,
    text,
    costUsd: num(json.total_cost_usd),
    tokens: tokensOf(json.usage),
    turns: num(json.num_turns),
  };
  const subtype = typeof json.subtype === "string" ? json.subtype : "";
  if (json.is_error === true || code !== 0 || subtype.startsWith("error")) {
    const error = text || stderr.trim() || subtype || `exit ${code}`;
    let kind: AgentKind = "error";
    if (USAGE_LIMIT.test(error)) kind = "usage-limit";
    else if (subtype === "error_max_turns") kind = "max-turns";
    return { ...withCost, kind, error: error.slice(0, 300) };
  }
  return { ...withCost, kind: "ok" };
}

/** Runs one fresh agent. Never throws; every failure is a result kind. */
export async function invokeAgent(o: InvokeOptions): Promise<AgentResult> {
  const start = o.now();
  let args: string[];
  try {
    args = buildClaudeArgs(o);
  } catch (e) {
    return {
      role: o.role,
      kind: "error",
      text: "",
      costUsd: 0,
      tokens: zero,
      turns: 0,
      durationMs: 0,
      error: (e as Error).message,
    };
  }
  const r = await o.proc.run({
    bin: o.bin ?? "claude",
    args,
    cwd: o.cwd,
    env: buildAgentEnv(o.env, { pass: o.envPass }),
    input: o.brief,
    timeoutMs: o.timeoutMs,
  });
  const durationMs = o.now() - start;
  if (r.timedOut)
    return {
      role: o.role,
      kind: "timeout",
      text: "",
      costUsd: 0,
      tokens: zero,
      turns: 0,
      durationMs,
      error: `no answer in ${Math.round(o.timeoutMs / 1000)}s`,
    };
  return parseClaudeResult(o.role, r.stdout, r.stderr, r.code, durationMs);
}
