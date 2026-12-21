import { describe, expect, it } from "vitest";

import { describeChecks, failureTail, runChecks } from "./checks.js";
import { fakeGit, fakeProc, ok } from "./fakes.js";
import type { CheckCommands, ProcessSpec } from "./types.js";

// rachetari.json `commands.setup` and `commands.e2e` (evaluation 2026-12-21, change 2).
const UP = ["docker", "compose", "up", "-d"];
const MIGRATE = ["pnpm", "db:migrate:test"];
const E2E = ["pnpm", "playwright", "test"];

async function check(
  commands: Partial<CheckCommands> | undefined,
  fail: (s: ProcessSpec) => boolean = () => false,
  extra: { env?: Record<string, string>; envPass?: string[] } = {},
) {
  const { git } = fakeGit([[(a) => a[0] === "diff", ok("M\tsrc/a.ts")]]);
  const { proc, specs } = fakeProc((s) =>
    fail(s) ? { code: 1, stdout: `FAIL ${s.args.join(" ")}` } : {},
  );
  const report = await runChecks(
    { git, proc, env: extra.env ?? {} },
    {
      cwd: "/w",
      base: "develop",
      filesInScope: ["src/"],
      riskPaths: {},
      commands,
      envPass: extra.envPass,
      platform: "linux",
      timeoutMs: 1000,
    },
  );
  const ran = specs.map((s) => [s.bin, ...s.args].join(" "));
  return { report, ran, specs };
}

describe("setup steps", () => {
  it("run in order in the worktree before lint, typecheck and tests", async () => {
    const { report, ran, specs } = await check({ setup: [UP, MIGRATE] });
    expect(ran).toEqual([
      "docker compose up -d",
      "pnpm db:migrate:test",
      "pnpm lint",
      "pnpm typecheck",
      "pnpm vitest run --changed develop",
    ]);
    expect(specs.every((s) => s.cwd === "/w")).toBe(true);
    expect(report.ok).toBe(true);
    expect(report.runs.map((r) => r.id)).toEqual([
      "setup",
      "lint",
      "typecheck",
      "tests",
      "scope",
    ]);
  });

  it("a failing step fails the checks with its tail, and nothing after it runs", async () => {
    const { report, ran } = await check({ setup: [UP, MIGRATE] }, (s) =>
      s.args.includes("db:migrate:test"),
    );
    expect(report.ok).toBe(false);
    expect(ran).toEqual(["docker compose up -d", "pnpm db:migrate:test"]);
    const tail = failureTail(report);
    expect(tail).toContain("## setup");
    expect(tail).toContain("step 2 of 2 failed: pnpm db:migrate:test");
    expect(tail).toContain("FAIL db:migrate:test");
    expect(report.runs.find((r) => r.id === "scope")?.ok).toBe(true);
  });

  it("a malformed setup fails the checks without running anything", async () => {
    const { report, ran } = await check({
      setup: ["docker compose up"] as unknown as string[][],
    });
    expect(report.ok).toBe(false);
    expect(ran).toEqual([]);
    expect(failureTail(report)).toContain("list of argv lists");
  });

  it("absent or empty: no setup run, the checks as before", async () => {
    for (const commands of [undefined, { setup: [] }]) {
      const { report, ran } = await check(commands);
      expect(ran).toHaveLength(3);
      expect(report.runs.map((r) => r.id)).not.toContain("setup");
    }
  });
});

describe("the e2e check", () => {
  it("runs after tests when configured", async () => {
    const { report, ran } = await check({ e2e: E2E });
    expect(ran.at(-1)).toBe("pnpm playwright test");
    expect(report.runs.map((r) => r.id)).toEqual([
      "lint",
      "typecheck",
      "tests",
      "e2e",
      "scope",
    ]);
  });

  it("fails the checks with its tail", async () => {
    const { report } = await check({ e2e: E2E }, (s) =>
      s.args.includes("playwright"),
    );
    expect(report.ok).toBe(false);
    expect(failureTail(report)).toContain("## e2e");
  });

  it("is not run when an earlier check failed", async () => {
    const { ran } = await check({ e2e: E2E }, (s) => s.args[0] === "lint");
    expect(ran).not.toContain("pnpm playwright test");
  });

  it("is not run when absent, and is skipped on purpose when empty", async () => {
    expect((await check(undefined)).ran).toHaveLength(3);
    const empty = await check({ e2e: [] });
    expect(empty.ran).toHaveLength(3);
    expect(empty.report.runs.find((r) => r.id === "e2e")).toMatchObject({
      ok: true,
      skipped: true,
    });
  });
});

describe("agentEnv.pass reaches the check commands", () => {
  it("passes the listed test variables and still drops the rest", async () => {
    const { specs } = await check({ setup: [MIGRATE] }, () => false, {
      env: { DATABASE_URL_TEST: "postgres://test", DATABASE_URL: "prod" },
      envPass: ["DATABASE_URL_TEST"],
    });
    for (const s of specs) {
      expect(s.env?.["DATABASE_URL_TEST"]).toBe("postgres://test");
      expect(s.env).not.toHaveProperty("DATABASE_URL");
    }
  });
});

describe("describeChecks lists setup and e2e for the brief", () => {
  it("shows the setup steps first and e2e last, only when configured", () => {
    expect(
      describeChecks("linux", { setup: [UP, MIGRATE], e2e: E2E }).split("\n"),
    ).toEqual([
      "  setup (in order, before the rest): docker compose up -d; then pnpm db:migrate:test",
      "  lint: pnpm lint",
      "  typecheck: pnpm typecheck",
      "  tests: pnpm vitest run --changed develop",
      "  e2e: pnpm playwright test",
    ]);
    expect(describeChecks("linux", { e2e: [] })).toContain(
      "e2e: skipped (not configured)",
    );
    expect(describeChecks("linux", undefined)).not.toMatch(/setup|e2e/);
  });
});
