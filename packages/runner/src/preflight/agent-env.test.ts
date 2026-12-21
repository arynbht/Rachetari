import { describe, expect, it } from "vitest";

import {
  agentDenyRules,
  agentEnvProblems,
  buildAgentEnv,
} from "./agent-env.js";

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

describe("agentEnv.pass: test-scoped variables the owner names", () => {
  const withTest = {
    ...source,
    DATABASE_URL_TEST: "postgres://localhost/test",
    redis_url_test: "redis://localhost",
  };
  it("passes exactly the listed names, case-insensitively, and nothing else", () => {
    const env = buildAgentEnv(withTest, {
      pass: ["DATABASE_URL_TEST", "REDIS_URL_TEST", "MISSING_ONE"],
    });
    expect(env["DATABASE_URL_TEST"]).toBe("postgres://localhost/test");
    expect(env["redis_url_test"]).toBe("redis://localhost");
    expect(env).not.toHaveProperty("MISSING_ONE");
    expect(env).not.toHaveProperty("DATABASE_URL");
    expect(env).not.toHaveProperty("AWS_SECRET_ACCESS_KEY");
  });
  it("never passes a pattern or an API-key variable, even if listed", () => {
    const env = buildAgentEnv(withTest, {
      pass: ["DATABASE_*", "*", "ANTHROPIC_API_KEY"],
    });
    expect(env).not.toHaveProperty("DATABASE_URL_TEST");
    expect(env).not.toHaveProperty("DATABASE_URL");
    expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
  });
  it("cannot override the fixed git variables", () => {
    const env = buildAgentEnv(source, { pass: ["GIT_TERMINAL_PROMPT"] });
    expect(env["GIT_TERMINAL_PROMPT"]).toBe("0");
  });
  it("agentEnvProblems accepts plain names and names wildcards, bad shapes and API keys", () => {
    expect(agentEnvProblems(undefined)).toEqual([]);
    expect(agentEnvProblems({ pass: [] })).toEqual([]);
    expect(agentEnvProblems({ pass: ["DATABASE_URL_TEST", "_X1"] })).toEqual(
      [],
    );
    expect(agentEnvProblems({ pass: "DATABASE_URL_TEST" })).toHaveLength(1);
    expect(agentEnvProblems(["DATABASE_URL_TEST"])).toHaveLength(1);
    const bad = agentEnvProblems({
      pass: ["DB_*", "1ABC", "A-B", 7, "anthropic_api_key"],
    });
    expect(bad).toHaveLength(5);
    expect(bad[0]).toMatch(/no wildcards/);
    expect(bad[4]).toMatch(/API-key/);
  });
  it("still denies reading .env files to agents", () => {
    expect(agentDenyRules()).toContain("Read(**/.env)");
  });
});
