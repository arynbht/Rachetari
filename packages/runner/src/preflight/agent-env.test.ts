import { describe, expect, it } from "vitest";

import { agentDenyRules, buildAgentEnv } from "./agent-env.js";

const source = {
  Path: "C:/bin",
  USERPROFILE: "C:/Users/me",
  SystemRoot: "C:/Windows",
  TEMP: "C:/tmp",
  CLAUDE_CODE_OAUTH_TOKEN: "login",
  CLAUDE_CONFIG_DIR: "C:/Users/me/.claude",
  ANTHROPIC_API_KEY: "sk-key",
  DATABASE_URL: "postgres://x",
  SUPABASE_SERVICE_KEY: "s",
  GOOGLE_APPLICATION_CREDENTIALS: "c.json",
  AWS_SECRET_ACCESS_KEY: "a",
  GH_TOKEN: "t",
  NPM_TOKEN: "n",
  GIT_TERMINAL_PROMPT: "1",
};

describe("buildAgentEnv", () => {
  it("passes the allowlist and the Claude login, case-insensitively", () => {
    const env = buildAgentEnv(source);
    expect(env["Path"]).toBe("C:/bin");
    expect(env["SystemRoot"]).toBe("C:/Windows");
    expect(env["CLAUDE_CODE_OAUTH_TOKEN"]).toBe("login");
    expect(env["CLAUDE_CONFIG_DIR"]).toBeDefined();
  });
  it("drops database, deploy, cloud and token variables", () => {
    const env = buildAgentEnv(source);
    for (const k of [
      "DATABASE_URL",
      "SUPABASE_SERVICE_KEY",
      "GOOGLE_APPLICATION_CREDENTIALS",
      "AWS_SECRET_ACCESS_KEY",
      "GH_TOKEN",
      "NPM_TOKEN",
    ])
      expect(env).not.toHaveProperty(k);
  });
  it("passes the API key only on request", () => {
    expect(buildAgentEnv(source)).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(
      buildAgentEnv(source, { allowApiKey: true })["ANTHROPIC_API_KEY"],
    ).toBe("sk-key");
  });
  it("always forbids git prompts", () => {
    const env = buildAgentEnv(source);
    expect(env["GIT_TERMINAL_PROMPT"]).toBe("0");
    expect(env["GCM_INTERACTIVE"]).toBe("never");
  });
});

describe("agentDenyRules", () => {
  it("denies reading .env files", () => {
    expect(agentDenyRules()).toContain("Read(**/.env*)");
  });
});
