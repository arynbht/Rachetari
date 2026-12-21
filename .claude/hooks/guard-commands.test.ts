import { describe, expect, it } from "vitest";

import { ruleVerdict, startsVitest, verdict } from "./guard-commands.mjs";

const idle = () => false;
const busy = () => true;

describe("guard-commands: owner steps", () => {
  it("denies merging, marking ready and pushes to main", () => {
    expect(verdict("gh pr merge 12 --squash")).toBe("gh pr merge");
    expect(verdict("gh pr ready 12")).toBe("gh pr ready");
    expect(verdict("git push origin HEAD:main")).toBe("git push to main");
    expect(verdict("git push origin feature")).toBe("");
  });
});

describe("guard-commands: search rules (.claude/rules/search.md)", () => {
  it("refuses a recursive grep in any spelling", () => {
    for (const cmd of [
      "grep -r foo .",
      "grep -rn foo src",
      "grep -Rio foo .",
      "grep --recursive foo .",
      "cd x && grep -nr foo .",
      "bash -c 'grep -r foo ~/.claude'",
    ])
      expect(ruleVerdict(cmd, idle), cmd).toContain("recursive grep");
  });

  it("lets a grep over named files or a pipe through", () => {
    expect(ruleVerdict("grep -n foo src/a.ts", idle)).toBe("");
    expect(ruleVerdict("git log --oneline | grep fix", idle)).toBe("");
    expect(ruleVerdict("rg -n foo packages", idle)).toBe("");
  });

  it("refuses a repeat count of 100 or more, and allows two digits", () => {
    expect(ruleVerdict("rg -o '.{0,1500}token.{0,1500}' x.jsonl", idle)).toContain(
      "repeat count",
    );
    expect(ruleVerdict("grep -oE 'a{200}' f.txt", idle)).toContain("repeat count");
    expect(ruleVerdict("rg 'a{2,99}' src", idle)).toBe("");
  });
});

describe("guard-commands: one test run at a time (.claude/rules/test-runs.md)", () => {
  it("knows the commands that start vitest", () => {
    expect(startsVitest("pnpm", ["test"])).toBe(true);
    expect(startsVitest("pnpm", ["exec", "vitest", "run"])).toBe(true);
    expect(startsVitest("npx", ["vitest", "run", "a.test.ts"])).toBe(true);
    expect(startsVitest("vitest", ["run"])).toBe(true);
    expect(startsVitest("pnpm", ["lint"])).toBe(false);
    expect(startsVitest("git", ["commit", "-m", "test"])).toBe(false);
  });

  it("refuses a test run only while another vitest is running", () => {
    expect(ruleVerdict("pnpm test", busy)).toContain("second test run");
    expect(ruleVerdict("pnpm exec vitest run kit", busy)).toContain(
      "second test run",
    );
    expect(ruleVerdict("pnpm test", idle)).toBe("");
    expect(ruleVerdict("pnpm lint", busy)).toBe("");
  });
});
