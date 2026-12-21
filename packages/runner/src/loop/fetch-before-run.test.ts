import { describe, expect, it } from "vitest";

import { fakeGit, fakePipelineDeps, fakeProc } from "../pipeline/fakes.js";
import type { CardRunResult } from "../pipeline/types.js";
import { runLoop } from "./run-loop.js";
import type { LoopDeps, LoopInput, StateStore } from "./types.js";

type Rule = Parameters<typeof fakeGit>[0][number];

function run(rules: Rule[], base?: string) {
  const g = fakeGit([
    ...rules,
    [(a) => a[0] === "rev-parse", { stdout: "develop\n" }],
    [(a) => a[0] === "rev-list", { stdout: "0\n" }],
  ]);
  const files = new Map<string, string>();
  const store: StateStore = {
    writeAtomic: (p, t) => Promise.resolve(void files.set(p, t)),
    readText: (p) => Promise.resolve(files.get(p)),
  };
  const ran: string[] = [];
  const deps: LoopDeps = {
    pipeline: fakePipelineDeps(g.git, fakeProc(() => ({})).proc),
    preflight: undefined as never,
    store,
    preflightFn: () => Promise.resolve({ ok: true, results: [] }),
    runCardFn: (_d, i) => {
      ran.push(i.cardId);
      return Promise.resolve<CardRunResult>({
        cardId: i.cardId,
        outcome: { kind: "merged", sha: "m1" },
        agents: [],
        fixRounds: 0,
        startedAt: 0,
        endedAt: 1,
      });
    },
  };
  const card = (id: string) => ({
    cardId: id,
    cardPath: "CARD.md",
    cardText: id,
    filesInScope: ["src/"],
    gate: "low" as const,
  });
  const input: LoopInput = {
    repoPath: "/r/app",
    rachetariJsonPath: "/r/app/rachetari.json",
    cards: [card("a"), card("b")],
    config: { riskPaths: {}, review: "per-card" },
    ...(base ? { base } : {}),
  };
  return runLoop(deps, input).then((sum) => ({
    sum,
    ran,
    cmds: g.calls.map((c) => c.args.join(" ")),
  }));
}
const behind: Rule[] = [
  [
    (a) =>
      a[0] === "merge-base" && a[2] === "origin/develop" && a[3] === "develop",
    { code: 1 },
  ],
];

describe("runLoop fetches origin/develop before the first card", () => {
  it("fetches once, before any card runs", async () => {
    const { sum, ran, cmds } = await run([]);
    expect(cmds.filter((c) => c === "fetch origin develop")).toHaveLength(1);
    expect(sum.stopReason).toBe("complete");
    expect(ran).toEqual(["a", "b"]);
  });

  it("fast-forwards a behind local develop and carries on", async () => {
    const { sum, cmds } = await run(behind);
    expect(cmds).toContain("merge --ff-only origin/develop");
    expect(sum.stopReason).toBe("complete");
  });

  it("stops with develop-hold, running no card, when develop diverged", async () => {
    const { sum, ran, cmds } = await run([
      ...behind,
      [
        (a) =>
          a[0] === "merge-base" &&
          a[2] === "develop" &&
          a[3] === "origin/develop",
        { code: 1 },
      ],
    ]);
    expect(sum.stopReason).toBe("develop-hold");
    expect(sum.state.stopDetail).toMatch(/diverged/);
    expect(ran).toEqual([]);
    expect(cmds.some((c) => c.startsWith("push"))).toBe(false);
  });

  it("stops with develop-hold when the fetch fails", async () => {
    const { sum, ran } = await run([
      [(a) => a[0] === "fetch", { code: 1, stderr: "offline" }],
    ]);
    expect(sum.stopReason).toBe("develop-hold");
    expect(ran).toEqual([]);
  });
});
