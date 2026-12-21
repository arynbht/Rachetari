import { agentDenyRules } from "../preflight/agent-env.js";

/**
 * Headless permission mode for unattended agents (refit 4.9, owner decision 2026-12-08,
 * the "recommended" option): `--permission-mode acceptEdits`, an explicit `--allowedTools`
 * allowlist, and `--disallowedTools` deny rules. The bypass modes are refused in code.
 *
 * Why: `claude -p` cannot ask, so an unlisted Bash command is refused and the card stalls.
 * acceptEdits auto-accepts file edits only; the allowlist names the commands a builder
 * needs; the deny list blocks merging, readying PRs, force pushes and pushes to main or
 * staging even if an allow rule would match. Reviewers get no Edit or Write.
 *
 * The flag spellings (`--permission-mode`, `--allowedTools`, `--disallowedTools`) were
 * checked against `claude --help`; rule-matching behaviour (e.g. how `Bash(git push*main*)`
 * globs, and whether deny beats allow) is UNVERIFIED until a real trial run.
 *
 * Override from rachetari.json `agentPermissions` (all keys optional):
 *   { "mode": "acceptEdits",
 *     "builder":  { "allowedTools": [...], "disallowedTools": [...] },
 *     "reviewer": { "allowedTools": [...], "disallowedTools": [...] } }
 * Both lists are ADDED to the built-in ones: `allowedTools` extends the role's allowlist
 * (trial F4: replacing it silently dropped Edit, Write, git and node), and
 * `disallowedTools` extends the denies and can never remove one.
 *
 * Allowlist gap for npm repos: the built-in builder allowlist names pnpm, corepack, node
 * and npx, but not npm. A repo that uses npm must add its own rules, for example
 * `agentPermissions.builder.allowedTools: ["Bash(npm run:*)", "Bash(npm test:*)"]` in
 * rachetari.json. The built-in list is deliberately not widened.
 *
 * Installs are always denied: a card worktree's `node_modules` is a link to the main
 * checkout's (link-deps.ts), so `npm ci` or `pnpm install` there would rewrite or wipe the
 * main checkout's packages. A card that needs a dependency is a stop-and-ask diff anyway.
 */
/** The agent roles (same values as `Role` in types.ts; kept local to avoid an import cycle). */
type PermissionRole = "builder" | "reviewer";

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

/** Read-only, plus Bash to run the card's checks. No Edit, no Write. */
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

/** Package-manager commands that write node_modules; see the note on installs above. */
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
];

/** Always denied, for every role. Config can add to this list, never remove from it. */
export const ALWAYS_DENIED_TOOLS: readonly string[] = [
  "Bash(gh pr merge*)",
  "Bash(gh pr ready*)",
  "Bash(git push*main*)",
  "Bash(git push*staging*)",
  "Bash(git push --force*)",
  "Bash(git push -f*)",
  ...INSTALL_COMMANDS.map((c) => `Bash(${c}*)`),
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

/** The mode, allow list and deny list for one role. Pure. Throws on a bypass mode. */
export function resolvePermissions(
  role: PermissionRole,
  config?: AgentPermissionsConfig,
): ResolvedPermissions {
  const r = config?.[role];
  const base =
    role === "builder" ? BUILDER_ALLOWED_TOOLS : REVIEWER_ALLOWED_TOOLS;
  let allowed = unique([...base, ...(r?.allowedTools ?? [])]);
  if (role === "reviewer")
    // A reviewer is read-only whatever the config says.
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
