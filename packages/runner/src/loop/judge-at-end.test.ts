import { describe, expect, it } from "vitest";

import { fakeGit, fakePipelineDeps, fakeProc } from "../pipeline/fakes.js";
import type { CardRunResult, Outcome } from "../pipeline/types.js";
import { resume, runLoop } from "./run-loop.js";
import { parseRunState } from "./store.js";
import type { LoopCard, LoopDeps, LoopInput, StateStore } from "./types.js";

// The judge at the end of a run (refit 4.18), PR delivery (4.15) and a card branch an
// earlier run left behind (trial F15). The per-card order is in run-loop.test.ts.

const repo = "/r/app";
const has = (a: string[], ...w: string[]) => w.every((x) => a.includes(x));
const card = (id: string): LoopCard => ({
  cardId: id,
  cardPath: "CARD.md",
  cardText: `card ${id}`,
  filesInScope: ["src/"],
  gate: "low",
});
const input = (ids: string[], over: Partial<LoopInput> = {}): LoopInput => ({
  repoPath: repo,
  rachetariJsonPath: "/r/app/rachetari.json",
  cards: ids.map((i) => card(i)),
  config: { riskPaths: {}, review: "per-card" },
  ...over,
});
const merged: Outcome = { kind: "merged", sha: "m1" };
const held = (reason: string): Outcome => ({
  kind: "held",
  reason: reason as never,
  detail: "d",
});
const result = (id: string, outcome: Outcome): CardRunResult => ({
  cardId: id,
  outcome,
  agents: [],
  fixRounds: 0,
  startedAt: 0,
  endedAt: 1,
});

function setup(opts: { git?: ReturnType<typeof fakeGit> } = {}) {
  const g =
    opts.git ??
    fakeGit([
      [(a) => has(a, "rev-parse", "--verify", "--quiet"), { code: 1 }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
      [(a) => has(a, "diff", "--numstat"), { stdout: "3\t1\tsrc/a.ts\n" }],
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
    runCardFn: (_d, i) => {
      ran.push(i.cardId);
      return Promise.resolve(result(i.cardId, merged));
    },
    preflightFn: () => Promise.resolve({ ok: true, results: [] }),
    wait: () => Promise.resolve(),
  };
  return { deps, ran, git: g, files };
}

describe("the judge at the end (refit 4.18)", () => {
  /** Seams that log each stage: "build a", "judge a". */
  function staged(
    outcomes: Record<string, Outcome> = {},
    buildHolds: Record<string, Outcome> = {},
  ) {
    const s = setup();
    const log: string[] = [];
    s.deps.buildCardFn = (_d, i) => {
      log.push(`build ${i.cardId}`);
      const h = buildHolds[i.cardId];
      if (h)
        return Promise.resolve({ stage: "done", result: result(i.cardId, h) });
      return Promise.resolve({
        stage: "pre-checked",
        session: {
          cardId: i.cardId,
          deliver: () => Promise.reject(new Error("not used")),
          judgeAndDeliver: () => {
            log.push(`judge ${i.cardId}${i.deliver ? ` (${i.deliver})` : ""}`);
            return Promise.resolve(
              result(i.cardId, outcomes[i.cardId] ?? merged),
            );
          },
        },
      });
    };
    return { ...s, log };
  }
  const endInput = (
    cards: LoopCard[],
    config: Partial<LoopInput["config"]> = {},
  ): LoopInput => ({
    ...input([]),
    cards,
    config: { riskPaths: {}, review: "end", ...config },
  });

  it("builds every runnable card before the first review", async () => {
    const s = staged();
    const sum = await runLoop(
      s.deps,
      endInput([card("a"), card("b"), card("c")]),
    );
    expect(s.log).toEqual([
      "build a",
      "build b",
      "build c",
      "judge a",
      "judge b",
      "judge c",
    ]);
    expect(sum.cards.map((c) => c.outcome.kind)).toEqual([
      "merged",
      "merged",
      "merged",
    ]);
    expect(sum.usage.cards).toBe(3);
  });

  it("builds a dependent card in the next wave, after its parent is delivered", async () => {
    const s = staged();
    const b = { ...card("b"), dependsOn: ["a"] };
    await runLoop(s.deps, endInput([card("a"), b, card("c")]));
    expect(s.log).toEqual([
      "build a",
      "build c",
      "judge a",
      "judge c",
      "build b",
      "judge b",
    ]);
  });

  it("never builds a card whose parent was held", async () => {
    const s = staged({}, { a: held("checks-failed-twice") });
    const b = { ...card("b"), dependsOn: ["a"] };
    const sum = await runLoop(s.deps, endInput([card("a"), b]));
    expect(s.log).toEqual(["build a"]);
    expect(sum.cards[1]?.outcome).toMatchObject({
      kind: "held",
      reason: "parent-held",
    });
  });

  it("passes deliver: pr to the card, and a PR counts as delivered (refit 4.15)", async () => {
    const s = staged({ a: { kind: "pr-opened", url: "https://x/pr/1" } });
    const sum = await runLoop(s.deps, endInput([card("a")], { deliver: "pr" }));
    expect(s.log).toEqual(["build a", "judge a (pr)"]);
    expect(sum.usage.cards).toBe(1);
  });

  it("a card cap stops new builds and still judges the cards already built", async () => {
    const s = staged();
    const sum = await runLoop(s.deps, {
      ...endInput([card("a"), card("b"), card("c")]),
      limits: { maxCards: 2 },
    });
    expect(s.log).toEqual(["build a", "build b", "judge a", "judge b"]);
    expect(sum.stopReason).toBe("card-cap");
    expect(sum.usage.cards).toBe(2);
  });

  it("resume judges a pre-checked card without building it again", async () => {
    const s = staged();
    s.deps.attachCardFn = (_d, i) =>
      Promise.resolve({
        cardId: i.cardId,
        deliver: () => Promise.reject(new Error("not used")),
        judgeAndDeliver: () => {
          s.log.push(`judge ${i.cardId} (attached)`);
          return Promise.resolve({
            cardId: i.cardId,
            outcome: merged,
            agents: [],
            fixRounds: 0,
            startedAt: 0,
            endedAt: 1,
          });
        },
      });
    const st = parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 0, reviewableLines: 0 },
        cards: [{ card: card("a"), status: "running", step: "pre-checked" }],
      }),
    )!;
    const sum = await resume(s.deps, endInput([card("a")]), st);
    expect(s.log).toEqual(["judge a (attached)"]);
    expect(sum.cards[0]?.outcome.kind).toBe("merged");
  });
});

describe("a card branch left by an earlier run (trial F15)", () => {
  it("is kept under a tag, then the card is built again", async () => {
    const g = fakeGit([
      [(a) => has(a, "rev-parse", "--verify", "--quiet"), { stdout: "old\n" }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
      [(a) => has(a, "diff", "--numstat"), { stdout: "1\t0\tsrc/a.ts\n" }],
    ]);
    const s = setup({ git: g });
    const sum = await runLoop(s.deps, input(["a"], { runId: "run-9" }));
    const tag = g.calls.find((c) => c.args[0] === "tag");
    expect(tag?.args).toEqual([
      "tag",
      "-f",
      "rachetari/held/a/run-9",
      "refs/heads/card/a",
    ]);
    const del = g.calls.findIndex((c) => has(c.args, "branch", "-D", "card/a"));
    expect(del).toBeGreaterThan(g.calls.indexOf(tag!));
    expect(s.ran).toEqual(["a"]);
    expect(sum.state.cards[0]?.recovered?.join(" ")).toContain(
      "rachetari/held/a/run-9",
    );
  });
});
