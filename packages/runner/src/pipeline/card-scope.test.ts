import { describe, expect, it } from "vitest";

import { runChecks } from "./checks.js";
import { detectDiffFindings, parseNameStatus } from "./diff.js";
import { fakeGit, fakeProc, ok } from "./fakes.js";

const out = (files: string, cardPath?: string, scope = ["src/"]) =>
  detectDiffFindings(parseNameStatus(files), {}, scope, cardPath).map(
    (f) => `${f.kind}:${f.path}`,
  );

describe("the card's own file in the scope check", () => {
  it("is allowed when it is the exact card path", () => {
    expect(out("M\tcards/T-0010.md\nM\tsrc/a.ts", "cards/T-0010.md")).toEqual(
      [],
    );
  });
  it("is flagged when no card path is given (default unchanged)", () => {
    expect(out("M\tcards/T-0010.md")).toEqual(["out-of-scope:cards/T-0010.md"]);
  });
  it("still flags another file under cards/", () => {
    expect(out("M\tcards/T-0011.md", "cards/T-0010.md")).toEqual([
      "out-of-scope:cards/T-0011.md",
    ]);
  });
  it("still flags nested and prefixed lookalikes", () => {
    expect(
      out(
        "M\tcards/sub/cards/T-0010.md\nM\tx/cards/T-0010.md\nM\tcards/T-0010.md.bak",
        "cards/T-0010.md",
      ),
    ).toEqual([
      "out-of-scope:cards/sub/cards/T-0010.md",
      "out-of-scope:x/cards/T-0010.md",
      "out-of-scope:cards/T-0010.md.bak",
    ]);
  });
  it("normalises backslashes and a leading ./ in the card path", () => {
    expect(out("M\tcards/T-0010.md", "cards\\T-0010.md")).toEqual([]);
    expect(out("M\tcards/T-0010.md", "./cards/T-0010.md")).toEqual([]);
  });
  it("runChecks passes the scope check with cardPath and fails without it", async () => {
    const run = async (cardPath?: string) => {
      const { git } = fakeGit([
        [(a) => a[0] === "diff", ok("M\tcards/T-0010.md")],
      ]);
      const { proc } = fakeProc(() => ({}));
      const r = await runChecks(
        { git, proc, env: {} },
        {
          cwd: "/w",
          base: "develop",
          filesInScope: ["src/"],
          riskPaths: {},
          platform: "linux",
          timeoutMs: 1000,
          cardPath,
        },
      );
      return r.runs.find((x) => x.id === "scope");
    };
    expect((await run("cards/T-0010.md"))?.ok).toBe(true);
    expect((await run())?.ok).toBe(false);
  });
});
