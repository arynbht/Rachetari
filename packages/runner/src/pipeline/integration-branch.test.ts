import { describe, expect, it } from "vitest";

import { mayRepush, repushDevelop, syncDevelop } from "../loop/repush.js";
import {
  claudeJson,
  fakeGit,
  type GitRule,
  fakePipelineDeps,
  fakeProc,
  ok,
} from "./fakes.js";
import { mergeLow } from "./merge-low.js";
import { runCard } from "./run-card.js";
import type { CardRunInput, PrOpener, ProcessSpec } from "./types.js";
import { assertNotProtected } from "./worktree.js";

// rachetari.json `integration` (evaluation 2026-12-21, change 2): low cards merge locally
// only into the integration branch; any other base gets a PR, never a merge or a push.

const input: CardRunInput = {
  repoPath: "/r/app",
  cardId: "c1",
  cardPath: "CARD.md",
  filesInScope: ["src/"],
  gate: "low",
  platform: "linux",
  config: { riskPaths: {} },
};
const approve = JSON.stringify({ approved: true, findings: [] });
const cmds = (calls: Array<{ args: string[] }>) =>
  calls.map((c) => c.args.join(" "));

function scenario(inp: Partial<CardRunInput>, checkedOut = "develop") {
  const rules: GitRule[] = [
    [(a) => a[0] === "diff", ok("M\tsrc/a.ts")],
    [
      (a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref",
      ok(`${checkedOut}\n`),
    ],
    [(a) => a[0] === "rev-parse", ok("sha1\n")],
  ];
  const { git, calls } = fakeGit(rules);
  const { proc, specs } = fakeProc((s: ProcessSpec) =>
    s.bin === "claude"
      ? {
          stdout: claudeJson({
            result: s.input?.includes("Commit to review") ? approve : "built",
          }),
        }
      : {},
  );
  const prs: Array<Parameters<PrOpener["open"]>[0]> = [];
  const deps = fakePipelineDeps(git, proc, {
    prs: {
      open: (a) => {
        prs.push(a);
        return Promise.resolve({ ok: true, url: "https://example.test/pr/9" });
      },
    },
    env: {
      PATH: "/bin",
      DATABASE_URL: "postgres://prod",
      DATABASE_URL_TEST: "postgres://localhost/test",
    },
  });
  return {
    run: () => runCard(deps, { ...input, ...inp }),
    calls,
    specs,
    prs,
    deps,
  };
}

describe("assertNotProtected and mayRepush with an integration branch", () => {
  it("exempts only the integration branch from main and staging", () => {
    expect(() => assertNotProtected("main")).toThrow(/protected/);
    expect(() => assertNotProtected("main", "main")).not.toThrow();
    expect(() => assertNotProtected("refs/heads/main", "main")).not.toThrow();
    expect(() => assertNotProtected("staging", "main")).toThrow(/protected/);
    expect(() => assertNotProtected("develop", "main")).not.toThrow();
  });
  it("allows merges and pushes into exactly the integration branch", () => {
    expect(mayRepush("develop")).toBe(true);
    expect(mayRepush("main")).toBe(false);
    // A release branch is never merged into locally, even as the integration branch.
    expect(mayRepush("main", "main")).toBe(false);
    expect(mayRepush("trunk", "trunk")).toBe(true);
    expect(mayRepush("develop", "main")).toBe(false);
    expect(mayRepush("", "")).toBe(false);
  });
});

describe("a base that is not the integration branch", () => {
  it.each(["main", "staging", "hotfix/login-500"])(
    "%s: a low card opens a PR into it, and nothing is merged into or pushed to it",
    async (base) => {
      const s = scenario({ base });
      const r = await s.run();
      expect(r.outcome).toEqual({
        kind: "pr-opened",
        url: "https://example.test/pr/9",
      });
      const c = cmds(s.calls);
      expect(
        c.find((x) => x.startsWith("worktree add"))?.endsWith(` ${base}`),
      ).toBe(true);
      expect(c.some((x) => x.includes("--no-ff"))).toBe(false);
      expect(c.filter((x) => x.startsWith("push"))).toEqual([
        "push -u origin card/c1",
      ]);
      expect(s.prs[0]?.base).toBe(base);
      expect(s.prs[0]?.body).toContain(`after ${base} was merged in`);
    },
  );

  it("mergeLow refuses it with no git call", async () => {
    const { git, calls } = fakeGit();
    const deps = fakePipelineDeps(git, fakeProc(() => ({})).proc);
    for (const [base, integration] of [
      ["main", "develop"],
      ["staging", "develop"],
      ["develop", "main"],
      ["hotfix/x", "develop"],
    ] as const) {
      const o = await mergeLow(deps, "/r/app", "card/c1", base, integration);
      expect(o).toMatchObject({ kind: "held", reason: "preflight" });
    }
    expect(calls).toHaveLength(0);
  });
});

describe("integration: main (trunk-based)", () => {
  it("a low card on main opens a PR into main: nothing merges into main unread (SCOPE.md)", async () => {
    const s = scenario(
      { base: "main", config: { riskPaths: {}, integration: "main" } },
      "main",
    );
    const r = await s.run();
    expect(r.outcome.kind).toBe("pr-opened");
    const c = cmds(s.calls);
    expect(c.some((x) => x.includes("--no-ff"))).toBe(false);
    expect(c.some((x) => x === "push origin main")).toBe(false);
    expect(s.prs[0]?.base).toBe("main");
  });

  it("a card on develop then opens a PR", async () => {
    const s = scenario({
      base: "develop",
      config: { riskPaths: {}, integration: "main" },
    });
    expect((await s.run()).outcome.kind).toBe("pr-opened");
  });

  it("repush and sync use the configured branch, and refuse any other", async () => {
    const a = fakeGit([
      [(x) => x[2] === "m1" && x[3] === "origin/trunk", { code: 1 }],
    ]);
    const r = await repushDevelop(a.git, {
      repoPath: "/r",
      base: "trunk",
      mergeSha: "m1",
      integration: "trunk",
    });
    expect(r.status).toBe("pushed");
    expect(cmds(a.calls)[0]).toBe("fetch origin trunk");
    expect(cmds(a.calls).at(-1)).toBe("push origin trunk");

    const b = fakeGit();
    const refused = await repushDevelop(b.git, {
      repoPath: "/r",
      base: "develop",
      mergeSha: "m1",
      integration: "trunk",
    });
    expect(refused.status).toBe("refused");
    expect(b.calls).toHaveLength(0);

    const c = fakeGit();
    const sync = await syncDevelop(c.git, {
      repoPath: "/r",
      base: "trunk",
      integration: "trunk",
    });
    expect(sync.status).toBe("up-to-date");
    expect(cmds(c.calls)).toEqual([
      "fetch origin trunk",
      "merge-base --is-ancestor origin/trunk trunk",
    ]);
  });
});

describe("agentEnv.pass in a card run", () => {
  it("gives agents and checks the listed test variables, never the rest", async () => {
    const s = scenario({
      config: { riskPaths: {}, agentEnv: { pass: ["DATABASE_URL_TEST"] } },
    });
    await s.run();
    expect(s.specs.length).toBeGreaterThan(2);
    for (const spec of s.specs) {
      expect(spec.env?.["DATABASE_URL_TEST"]).toBe("postgres://localhost/test");
      expect(spec.env).not.toHaveProperty("DATABASE_URL");
    }
  });
  it("passes none of them without the setting", async () => {
    const s = scenario({});
    await s.run();
    for (const spec of s.specs)
      expect(spec.env).not.toHaveProperty("DATABASE_URL_TEST");
  });
});
