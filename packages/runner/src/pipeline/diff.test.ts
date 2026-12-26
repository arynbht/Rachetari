import { describe, expect, it } from "vitest";

import {
  defaultCommands,
  failureTail,
  runChecks,
  trimOutput,
} from "./checks.js";
import {
  detectDiffFindings,
  detectSkippedTests,
  isTestFile,
  inScope,
  parseNameStatus,
} from "./diff.js";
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
    expect(k).not.toContain("test-changed:src/a.test.ts");
    expect(k).toContain("test-deleted:src/b.test.ts");
  });
  it("lets a migration the card's Files in scope name through, for the owner", () => {
    const f = detectDiffFindings(
      parseNameStatus("A\tdb/migrations/002.sql\nA\tdb/migrations/003.sql"),
      risk,
      ["db/migrations/002.sql"],
    );
    expect(f.map((x) => [x.kind, x.path, x.forOwner ?? false])).toEqual([
      ["migration", "db/migrations/002.sql", true],
      ["migration", "db/migrations/003.sql", false],
      ["out-of-scope", "db/migrations/003.sql", false],
    ]);
    const auth = detectDiffFindings(parseNameStatus("M\tsrc/auth/x.ts"), risk, [
      "src/",
    ]);
    expect(auth[0]?.forOwner).toBeUndefined();
  });
  it("lets a new test file through and flags out-of-scope files", () => {
    expect(kinds("A\tsrc/new.test.ts")).toEqual([]);
    expect(kinds("M\tdocs/x.md")).toEqual(["out-of-scope:docs/x.md"]);
  });
  it("treats a test renamed away from a test name as deleted", () => {
    expect(kinds("R90\tsrc/a.test.ts\tsrc/b.test.ts")).toEqual([]);
    expect(kinds("R90\tsrc/a.test.ts\tsrc/a-old.ts")).toContain(
      "test-deleted:src/a.test.ts",
    );
  });
});

describe("risky files the card names", () => {
  const planned = (path: string, scope: string[]) =>
    detectDiffFindings(
      [{ status: "M", path }],
      { auth: ["**/auth/**"], ciAgentConfig: [".github/**", ".claude/**"] },
      scope,
    ).map((f) => f.forOwner ?? false);
  it.each([
    ["the file itself", "src/auth/a.ts", "src/auth/a.ts", true],
    ["a glob for it", ".github/workflows/ci.yml", ".github/**", true],
    ["only a wide folder", "src/auth/a.ts", "src/", false],
    ["the agents' settings", ".claude/settings.json", ".claude/**", false],
  ])("%s", (_name, path, scope, forOwner) => {
    expect(planned(path, [scope])).toEqual([forOwner]);
  });
});

describe("detectSkippedTests", () => {
  it("finds added skips, once per file, and ignores removed ones", () => {
    const patch = [
      "diff --git a/src/a.test.ts b/src/a.test.ts",
      "--- a/src/a.test.ts",
      "+++ b/src/a.test.ts",
      "@@ -3 +3 @@",
      '-  it("works", () => {',
      '+  it.skip("works", () => {',
      '+  xit("other", () => {',
      "+++ b/src/b.test.ts",
      '-  describe.skip("old", () => {',
      '+  describe("old", () => {',
      "+++ b/src/c.test.ts",
      '+  test.skipIf(isWin)("paths", () => {',
    ].join("\n");
    expect(detectSkippedTests(patch).map((f) => `${f.kind}:${f.path}`)).toEqual(
      ["test-skipped:src/a.test.ts", "test-skipped:src/c.test.ts"],
    );
  });
});

describe("Python and Go tests", () => {
  it.each([
    "tests/test_api.py",
    "app/api_test.py",
    "pkg/store_test.go",
    "src/a.test.ts",
  ])("%s is a test file", (p) => expect(isTestFile(p)).toBe(true));
  it.each(["src/latest_api.py", "src/contest.go", "conftest.py"])(
    "%s is not",
    (p) => expect(isTestFile(p)).toBe(false),
  );

  it.each([
    "@pytest.mark.skip(reason='later')",
    "@pytest.mark.skipif(True)",
    "    pytest.skip('later')",
    "@unittest.skip('later')",
    '\tt.Skip("later")',
    "\tt.SkipNow()",
  ])("sees the skip in %s", (line) =>
    expect(detectSkippedTests(`+++ b/x\n+${line}`)).toHaveLength(1),
  );
  it.each(["rows.skip(2)", "@skipper", "list.Skip(1)"])(
    "leaves %s alone",
    (line) => expect(detectSkippedTests(`+++ b/x\n+${line}`)).toEqual([]),
  );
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
  it("holds a skipped test, lets a changed one through, and keeps planned migrations apart", async () => {
    const { git, calls } = fakeGit([
      [
        (a) => a.includes("-U0"),
        ok('+++ b/src/a.test.ts\n+  it.skip("x", () => {'),
      ],
      [(a) => a[0] === "diff", ok("M\tsrc/a.test.ts\nA\tdb/migrations/1.sql")],
    ]);
    const { proc } = fakeProc(() => ({}));
    const r = await runChecks(
      { git, proc, env: {} },
      { ...o, filesInScope: ["src/", "db/migrations/1.sql"] },
    );
    expect(calls.find((c) => c.args.includes("-U0"))?.args).toEqual([
      "diff",
      "-U0",
      "develop...HEAD",
      "--",
      "src/a.test.ts",
    ]);
    expect(r.stopAndAsk.map((f) => `${f.kind}:${f.path}`)).toEqual([
      "test-skipped:src/a.test.ts",
    ]);
    expect(r.forOwner.map((f) => `${f.kind}:${f.path}`)).toEqual([
      "migration:db/migrations/1.sql",
    ]);
    expect(r.ok).toBe(false);
  });
  it("uses pnpm.cmd on Windows", () => {
    expect(defaultCommands("win32").lint[0]).toBe("pnpm.cmd");
  });
});
