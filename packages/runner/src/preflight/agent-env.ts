import { GIT_ENV } from "./git.js";

/**
 * Environment for an agent child process (`claude -p`) and the runner's checks, built
 * from an allowlist. Nothing else is passed: no database, deploy, cloud, token or secret
 * variable, whatever its name, unless the owner names it in rachetari.json
 * `agentEnv.pass`. That list is for test-scoped values only (a test database URL, a
 * sandbox key); a production secret there reaches every agent. Names compare
 * case-insensitively (Windows).
 */

/** Needed to find programs, a home and a temp folder, and to run a shell. */
export const AGENT_ENV_ALLOWLIST: readonly string[] = [
  "PATH",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "TEMP",
  "TMP",
  "TMPDIR",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMDATA",
  "OS",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "USER",
  "USERNAME",
  "LOGNAME",
  "SHELL",
  "TERM",
  "LANG",
  "LC_ALL",
  "TZ",
  "NODE_OPTIONS",
  "FORCE_COLOR",
  "NO_COLOR",
];

/** The existing Claude Code login (subscription billing): where it lives and its OAuth token. */
export const AGENT_ENV_LOGIN: readonly string[] = [
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_OAUTH_TOKEN",
];

/** An API key bills per token (refit plan, Phase 4), so it passes only on request. */
export const AGENT_ENV_API_KEY: readonly string[] = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
];

/** Set on every agent: git must never wait for a person. */
export const AGENT_ENV_FIXED: Readonly<Record<string, string>> = {
  ...GIT_ENV,
};

export interface AgentEnvOptions {
  /** Pass the Anthropic API-key variables too (the per-token billing path). Default false. */
  allowApiKey?: boolean;
  /**
   * rachetari.json `agentEnv.pass`: extra names to pass when the runner has them. A name
   * that is not a plain variable name, or is an API-key variable, is never passed.
   */
  pass?: readonly string[] | undefined;
}

/** A plain environment variable name: letters, digits and `_`, not starting with a digit. */
export const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const API_KEY_NAMES = new Set(AGENT_ENV_API_KEY.map((n) => n.toUpperCase()));

/**
 * Why rachetari.json `agentEnv` can't be used, one line per problem; empty when it can.
 * `pass` must be a list of plain variable names: no wildcard or pattern (each name is
 * passed exactly), and not an Anthropic API-key variable (billing, see above).
 */
export function agentEnvProblems(agentEnv: unknown): string[] {
  if (agentEnv === undefined) return [];
  const pass: unknown =
    typeof agentEnv === "object" &&
    agentEnv !== null &&
    !Array.isArray(agentEnv)
      ? (agentEnv as { pass?: unknown }).pass
      : undefined;
  if (!Array.isArray(pass))
    return ["agentEnv.pass: a list of environment variable names"];
  const problems: string[] = [];
  for (const name of pass as unknown[]) {
    if (typeof name !== "string" || !ENV_NAME.test(name))
      problems.push(
        `agentEnv.pass: ${JSON.stringify(name)} is not a variable name (letters, digits and _; no wildcards)`,
      );
    else if (API_KEY_NAMES.has(name.toUpperCase()))
      problems.push(
        `agentEnv.pass: ${name} is an Anthropic API-key variable and is never passed this way`,
      );
  }
  return problems;
}

export function buildAgentEnv(
  source: Readonly<Record<string, string | undefined>>,
  options: AgentEnvOptions = {},
): Record<string, string> {
  const allowed = new Set(
    [
      ...AGENT_ENV_ALLOWLIST,
      ...AGENT_ENV_LOGIN,
      ...(options.allowApiKey ? AGENT_ENV_API_KEY : []),
      ...(options.pass ?? []).filter(
        (n) => ENV_NAME.test(n) && !API_KEY_NAMES.has(n.toUpperCase()),
      ),
    ].map((n) => n.toUpperCase()),
  );
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && allowed.has(name.toUpperCase()))
      env[name] = value;
  }
  return { ...env, ...AGENT_ENV_FIXED };
}

/**
 * Deny rules to hand to agents (Claude Code permission syntax). A worktree has no
 * untracked files, but an agent can read the main checkout by absolute path.
 */
export function agentDenyRules(): string[] {
  return [
    "Read(**/.env)",
    "Read(**/.env*)",
    "Read(//**/.env*)",
    "Read(**/*.pem)",
    "Read(**/*.key)",
    "Read(**/credentials*)",
    "Read(~/.ssh/**)",
    "Read(~/.aws/**)",
    "Read(~/.config/gcloud/**)",
    "Read(~/.rachetari/**)",
  ];
}
