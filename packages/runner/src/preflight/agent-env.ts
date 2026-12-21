import { GIT_ENV } from "./git.js";

/**
 * Environment for an agent child process (`claude -p`), built from an allowlist.
 * Nothing else is passed: no database, deploy, cloud, token or secret variable,
 * whatever its name. Names compare case-insensitively (Windows).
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
