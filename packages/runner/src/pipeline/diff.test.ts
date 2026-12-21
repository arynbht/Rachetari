import { describe, expect, it } from "vitest";

import {
  defaultCommands,
  failureTail,
  runChecks,
  trimOutput,
} from "./checks.js";
import { detectDiffFindings, inScope, parseNameStatus } from "./diff.js";
import { fakeGit, fakeProc, ok } from "./fakes.js";

const risk = {
  dependencies: ["**/package.json", "**/pnpm-lock.yaml"],
  migrations: ["**/migrations/**"],
  auth: ["**/auth/**"],
  ciAgentConfig: [".github/**", ".claude/**"],
};
const kinds = (out: string, scope = ["src/"]) =>
  detectDiffFindings(parseNameStatus(out), risk, scope).map(
    (f) => `${f.kind}:${f.path}`,
  );

describe("parseNameStatus", () => {
  it("reads add, modify, delete and rename", () => {
    expect(
      parseNameStatus("A\ta.ts\nM\tb.ts\nD\tc.ts\nR100\told.ts\tnew.ts\n"),
    ).toEqual([
      { status: "A", path: "a.ts" },
      { status: "M", path: "b.ts" },
      { status: "D", path: "c.ts" },
      { status: "R", oldPath: "old.ts", path: "new.ts" },
    ]);
  });
});

describe("inScope", () => {
  it("matches files, folders and globs", () => {
    expect(inScope("src/a.ts", ["src/a.ts"])).toBe(true);
    expect(inScope("src/x/a.ts", ["src/"])).toBe(true);
    expect(inScope("src/x/a.ts", ["src"])).toBe(true);
    expect(inScope("srcx/a.ts", ["src"])).toBe(false);
    expect(inScope("src/a.test.ts", ["src/**/*.test.ts"])).toBe(true);
    expect(inScope("lib/a.ts", ["src/"])).toBe(false);
  });
});

describe("detectDiffFindings", () => {
  it("flags each stop-and-ask kind", () => {
    const out = [
      "M\tpackage.json",
      "A\tdb/migrations/001.sql",
      "M\tsrc/auth/login.ts",
      "M\t.github/workflows/ci.yml",
      "M\t.claude/agents/x.md",
      "M\tsrc/a.test.ts",
      "D\tsrc/b.test.ts",
    ].join("\n");
    const k = kinds(out);
    expect(k).toContain("dependency:package.json");
    expect(k).toContain("migration:db/migrations/001.sql");
    expect(k).toContain("risk-path:src/auth/login.ts");
    expect(k).toContain("ci-agent-config:.github/workflows/ci.yml");
    expect(k).toContain("ci-agent-config:.claude/agents/x.md");
    expect(k).toContain("test-changed:src/a.test.ts");
    expect(k).toContain("test-deleted:src/b.test.ts");
  });
  it("lets a new test file through and flags out-of-scope files", () => {
    expect(kinds("A\tsrc/new.test.ts")).toEqual([]);
    expect(kinds("M\tdocs/x.md")).toEqual(["out-of-scope:docs/x.md"]);
  });
  it("catches the old path of a renamed test", () => {
    expect(kinds("R90\tsrc/a.test.ts\tsrc/b.test.ts")).toContain(
      "test-changed:src/b.test.ts",
    );
  });
});

describe("trimOutput", () => {
  it("passes short output whole and trims long output to failures plus tail", () => {
    expect(trimOutput("ok\nfine")).toBe("ok\nfine");
    const long = Array.from({ length: 500 }, (_, i) =>
      i === 100 ? "FAIL a.test.ts" : `line ${i}`,
    ).join("\n");
    const t = trimOutput(long);
    expect(t).toContain("FAIL a.test.ts");
    expect(t).toContain("line 499");
    expect(t).not.toContain("line 300");
  });
});

describe("runChecks", () => {
  const o = {
    cwd: "/wt",
    base: "develop",
    filesInScope: ["src/"],
    riskPaths: risk,
    platform: "linux",
    timeoutMs: 1,
  };
  it("passes when every command and the diff are clean", async () => {
    const { git } = fakeGit([[(a) => a[0] === "diff", ok("M\tsrc/a.ts")]]);
    const { proc, specs } = fakeProc(() => ({}));
    const r = await runChecks(
      { git, proc, env: { PATH: "p", SECRET: "s" } },
      o,
    );
    expect(r.ok).toBe(true);
    expect(specs.map((s) => s.args.join(" "))).toEqual([
      "lint",
      "typecheck",
      "vitest run --changed develop",
    ]);
    expect(specs[0]?.env).not.toHaveProperty("SECRET");
  });
  it("fails with a trimmed tail and uses configured commands", async () => {
    const { git } = fakeGit([[(a) => a[0] === "diff", ok("M\tsrc/a.ts")]]);
    const { proc, specs } = fakeProc((s) =>
      s.args[0] === "tc" ? { code: 1, stdout: "error TS1" } : {},
    );
    const r = await runChecks(
      { git, proc, env: {} },
      { ...o, commands: { typecheck: ["x", "tc"] } },
    );
    expect(r.ok).toBe(false);
    expect(specs[1]?.bin).toBe("x");
    expect(failureTail(r)).toContain("## typecheck\nerror TS1");
  });
  it("reports stop-and-ask and out-of-scope separately", async () => {
    const { git } = fakeGit([
      [(a) => a[0] === "diff", ok("M\tpackage.json\nM\tdocs/x.md")],
    ]);
    const { proc } = fakeProc(() => ({}));
    const r = await runChecks({ git, proc, env: {} }, o);
    expect(r.ok).toBe(false);
    expect(r.stopAndAsk.map((f) => f.kind)).toEqual(["dependency"]);
    expect(r.runs.find((x) => x.id === "scope")?.tail).toContain("docs/x.md");
  });
  it("uses pnpm.cmd on Windows", () => {
    expect(defaultCommands("win32").lint[0]).toBe("pnpm.cmd");
  });
});
