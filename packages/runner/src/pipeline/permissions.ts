import { agentDenyRules } from "../preflight/agent-env.js";

/**
 * `claude -p` cannot ask, so an unlisted Bash command is refused and the card stalls.
 * `--permission-mode acceptEdits` is the owner's decision of 2026-12-08 (refit 4.9).
 *
 * Override from rachetari.json `agentPermissions` (all keys optional):
 *   { "mode": "acceptEdits",
 *     "builder":  { "allowedTools": [...], "disallowedTools": [...] },
 *     "reviewer": { "allowedTools": [...], "disallowedTools": [...] } }
 * Both lists are ADDED to the built-in ones: `allowedTools` extends the role's allowlist
 * (trial F4: replacing it silently dropped Edit, Write, git and node), and
 * `disallowedTools` extends the denies and can never remove one.
 */
/** Defined here, not in types.ts, which imports this file: no cycle. */
export type Role = "builder" | "reviewer";

export const DEFAULT_PERMISSION_MODE = "acceptEdits";

/** Modes that skip permission checks. Never passed, whatever the config says. */
export const FORBIDDEN_PERMISSION_MODES: readonly string[] = [
  "bypassPermissions",
  "dangerously-skip-permissions",
];

/** Flags the runner never passes to an agent. */
export const FORBIDDEN_FLAGS: readonly string[] = [
  "--dangerously-skip-permissions",
  "--allow-dangerously-skip-permissions",
];

const BASH_PREFIXES = [
  "git status",
  "git diff",
  "git add",
  "git commit",
  "git log",
  "pnpm",
  "corepack",
  "node",
  "npx tsc",
  "npx vitest",
  "npx eslint",
  "npx prettier",
];

export const BUILDER_ALLOWED_TOOLS: readonly string[] = [
  "Edit",
  "Write",
  "Read",
  "Grep",
  "Glob",
  ...BASH_PREFIXES.map((p) => `Bash(${p}:*)`),
];

export const REVIEWER_ALLOWED_TOOLS: readonly string[] = [
  "Read",
  "Grep",
  "Glob",
  "Bash(git status:*)",
  "Bash(git diff:*)",
  "Bash(git log:*)",
  "Bash(pnpm:*)",
  "Bash(corepack:*)",
  "Bash(node:*)",
  "Bash(npx tsc:*)",
  "Bash(npx vitest:*)",
  "Bash(npx eslint:*)",
  "Bash(npx prettier:*)",
];

/**
 * Package-manager commands that write node_modules. Always denied: a card worktree's
 * `node_modules` is a link to the main checkout's (link-deps.ts), so an install there
 * would rewrite or wipe the main checkout's packages.
 */
export const INSTALL_COMMANDS: readonly string[] = [
  "npm ci",
  "npm install",
  "npm i ",
  "npm uninstall",
  "npm update",
  "pnpm install",
  "pnpm i ",
  "pnpm add",
  "pnpm remove",
  "pnpm update",
  "corepack pnpm install",
  "corepack pnpm add",
  "yarn install",
  "yarn add",
  "yarn remove",
  "bun install",
  "bun add",
  "pnpm dlx",
  "yarn dlx",
];

/** The bare forms, which a `<command> *` pattern misses (`pnpm i` with nothing after). */
const BARE_INSTALLS: readonly string[] = ["npm i", "pnpm i", "yarn", "bun i"];

/** Always denied, for every role. Config can add to this list, never remove from it. */
export const ALWAYS_DENIED_TOOLS: readonly string[] = [
  "Bash(gh pr merge*)",
  "Bash(gh pr ready*)",
  "Bash(git push*main*)",
  "Bash(git push*staging*)",
  "Bash(git push --force*)",
  "Bash(git push -f*)",
  ...INSTALL_COMMANDS.map((c) => `Bash(${c}*)`),
  ...BARE_INSTALLS.map((c) => `Bash(${c})`),
];

export interface RolePermissionConfig {
  allowedTools?: string[];
  disallowedTools?: string[];
}

export interface AgentPermissionsConfig {
  mode?: string;
  builder?: RolePermissionConfig;
  reviewer?: RolePermissionConfig;
}

export interface ResolvedPermissions {
  mode: string;
  allowedTools: string[];
  disallowedTools: string[];
}

const unique = (xs: readonly string[]): string[] => [...new Set(xs)];

/** Throws on a bypass mode or an unknown-shaped mode; never returns one. */
export function assertSafeMode(mode: string): string {
  if (FORBIDDEN_PERMISSION_MODES.includes(mode) || /bypass|skip/i.test(mode))
    throw new Error(
      `refusing permission mode "${mode}": bypass modes are never allowed`,
    );
  if (!/^[A-Za-z]+$/.test(mode))
    throw new Error(`invalid permission mode "${mode}"`);
  return mode;
}

/** rachetari.json `commands`, as far as the rules need it (types.ts imports this file). */
type Commands = Partial<
  Record<"lint" | "typecheck" | "tests" | "e2e", readonly string[]>
>;

/** What an agent types: `npm`, not Windows' `npm.cmd`, which no rule would match. */
export const shellForm = (argv: readonly string[]): string =>
  argv.join(" ").replace(/^(\w+)\.cmd /, "$1 ");

/** A word that can stand in a permission rule and means itself in a shell. */
const PLAIN_WORD = /^[A-Za-z0-9@._/:=+-]+$/;

/**
 * Allow rules for the repo's own check commands (rachetari.json `commands`), which the
 * brief tells agents to run: exactly those commands, not the tool behind them. One with
 * a word a shell would read differently gets no rule.
 */
export function checkRules(commands: Commands | undefined): string[] {
  const { lint = [], typecheck = [], tests = [], e2e = [] } = commands ?? {};
  return [lint, typecheck, tests, e2e]
    .filter((argv) => argv.length > 0 && argv.every((w) => PLAIN_WORD.test(w)))
    .map((argv) => `Bash(${shellForm(argv)}:*)`);
}

/** The mode, allow list and deny list for one role. Pure. Throws on a bypass mode. */
export function resolvePermissions(
  role: Role,
  config?: AgentPermissionsConfig,
  commands?: Commands,
): ResolvedPermissions {
  const r = config?.[role];
  const base =
    role === "builder" ? BUILDER_ALLOWED_TOOLS : REVIEWER_ALLOWED_TOOLS;
  let allowed = unique([
    ...base,
    ...checkRules(commands),
    ...(r?.allowedTools ?? []),
  ]);
  if (role === "reviewer")
    allowed = allowed.filter(
      (t) => !/^(Edit|Write|MultiEdit|NotebookEdit)\b/.test(t),
    );
  return {
    mode: assertSafeMode(config?.mode ?? DEFAULT_PERMISSION_MODE),
    allowedTools: allowed,
    disallowedTools: unique([
      ...ALWAYS_DENIED_TOOLS,
      ...agentDenyRules(),
      ...(r?.disallowedTools ?? []),
      ...(role === "reviewer"
        ? ["Edit", "Write", "MultiEdit", "NotebookEdit"]
        : []),
    ]),
  };
}

/** The CLI flags for the permission settings. Rule lists are comma-joined. */
export function permissionArgs(p: ResolvedPermissions): string[] {
  return [
    "--permission-mode",
    p.mode,
    "--allowedTools",
    p.allowedTools.join(","),
    "--disallowedTools",
    p.disallowedTools.join(","),
  ];
}
