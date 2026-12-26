import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { fakeGit, fakePipelineDeps, fakeProc } from "../pipeline/fakes.js";
import type { CardRunResult, Outcome, RunEvent } from "../pipeline/types.js";
import { worktreePath } from "../pipeline/worktree.js";
import type { PreflightReport } from "../preflight/types.js";
import { renderReport } from "./report.js";
import { resume, runLoop } from "./run-loop.js";
import { createFileStore, parseRunState } from "./store.js";
import type { LoopCard, LoopDeps, LoopInput, StateStore } from "./types.js";

const repo = "/r/app";
const has = (a: string[], ...w: string[]) => w.every((x) => a.includes(x));
const card = (id: string, gate: "low" | "needs-you" = "low"): LoopCard => ({
  cardId: id,
  cardPath: "CARD.md",
  cardText: `card ${id}`,
  filesInScope: ["src/"],
  gate,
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

function memStore() {
  const files = new Map<string, string>();
  const writes: string[] = [];
  const store: StateStore = {
    writeAtomic(p, t) {
      files.set(p, t);
      writes.push(p);
      return Promise.resolve();
    },
    readText: (p) => Promise.resolve(files.get(p)),
  };
  return { store, files, writes };
}

/** Git where a merged card cleans up fully (clean, pushed, no worktree registered). */
const cleanGit = () =>
  fakeGit([
    // No card branch is left over from an earlier run.
    [(a) => has(a, "rev-parse", "--verify", "--quiet"), { code: 1 }],
    [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
    [(a) => has(a, "rev-list"), { stdout: "0\n" }],
    [(a) => has(a, "diff", "--numstat"), { stdout: "3\t1\tsrc/a.ts\n" }],
  ]);

function setup(
  outcomes: Record<string, Outcome | Outcome[]>,
  opts: {
    pf?: (n: number, cardText: string) => PreflightReport;
    git?: ReturnType<typeof fakeGit>;
    store?: StateStore;
  } = {},
) {
  const g = opts.git ?? cleanGit();
  const mem = memStore();
  const events: RunEvent[] = [];
  const ran: string[] = [];
  let pfCalls = 0;
  const deps: LoopDeps = {
    pipeline: fakePipelineDeps(g.git, fakeProc(() => ({})).proc),
    preflight: undefined as never,
    store: opts.store ?? mem.store,
    emit: (e) => events.push(e),
    runCardFn: (_d, i) => {
      ran.push(i.cardId);
      const o = outcomes[i.cardId] ?? merged;
      const outcome = Array.isArray(o) ? o.shift()! : o;
      return Promise.resolve<CardRunResult>({
        cardId: i.cardId,
        outcome,
        agents: [
          {
            role: "builder",
            kind: "ok",
            text: "",
            costUsd: 0.5,
            tokens: { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 },
            turns: 1,
            durationMs: 1,
          },
        ],
        fixRounds: 0,
        startedAt: 0,
        endedAt: 1,
      });
    },
    preflightFn: (i) =>
      Promise.resolve(
        opts.pf?.(++pfCalls, i.cardText) ?? { ok: true, results: [] },
      ),
    wait: () => Promise.resolve(),
  };
  return { deps, mem, events, ran, git: g };
}
const fail = (id: string): PreflightReport => ({
  ok: false,
  results: [{ id, status: "fail", reason: `${id} bad` }],
});

describe("runLoop", () => {
  it("runs cards in order, one at a time, and cleans up each merge", async () => {
    const s = setup({});
    const sum = await runLoop(s.deps, input(["a", "b"]));
    expect(s.ran).toEqual(["a", "b"]);
    expect(sum.stopReason).toBe("complete");
    expect(sum.cards.map((c) => c.outcome.kind)).toEqual(["merged", "merged"]);
    expect(sum.cards[0]?.cleanup?.status).toBe("cleaned");
    expect(sum.usage).toEqual({ cards: 2, reviewableLines: 8 });
    expect(sum.costUsd).toBe(1);
    expect(s.events.map((e) => e.type)).toContain("card-started");
    expect(s.events.at(-1)).toEqual({
      type: "run-stopped",
      reason: "complete",
    });
  });

  it("stops at the card cap and leaves the rest pending", async () => {
    const s = setup({});
    const sum = await runLoop(
      s.deps,
      input(["a", "b", "c"], { limits: { maxCards: 2 } }),
    );
    expect(sum.stopReason).toBe("card-cap");
    expect(s.ran).toEqual(["a", "b"]);
    expect(sum.cards[2]?.outcome).toEqual({ kind: "not-run" });
  });

  it("stops at the time cap", async () => {
    const s = setup({});
    let t = 0;
    s.deps.pipeline = { ...s.deps.pipeline, now: () => (t += 20 * 60_000) };
    const sum = await runLoop(
      s.deps,
      input(["a", "b", "c"], { limits: { maxMinutes: 30 } }),
    );
    expect(sum.stopReason).toBe("time-cap");
    expect(s.ran.length).toBeLessThan(3);
  });

  it("stops when preflight reports the review budget used", async () => {
    const s = setup(
      {},
      {
        pf: (n) =>
          n === 2 || n > 3
            ? {
                ok: false,
                results: [
                  {
                    id: "review-budget",
                    status: "fail",
                    reason: "card budget used: 1 of 1",
                    spent: true,
                  },
                ],
              }
            : { ok: true, results: [] },
      },
    );
    const sum = await runLoop(s.deps, input(["a", "b", "c"]));
    expect(sum.stopReason).toBe("review-budget");
    // Only the card the budget kept back waits for the next run.
    expect(s.ran).toEqual(["a", "c"]);
    expect(sum.state.cards[1]?.status).toBe("pending");
  });

  it("holds the card, not a clean budget stop, when rachetari.json can't be read", async () => {
    const s = setup({}, { pf: () => fail("review-budget") });
    const sum = await runLoop(s.deps, input(["a"]));
    expect(sum.stopReason).not.toBe("review-budget");
    expect(sum.cards[0]?.outcome).toMatchObject({
      kind: "held",
      reason: "preflight",
    });
  });

  it("stops on a usage limit and never retries it in a loop", async () => {
    const s = setup({
      a: { kind: "stopped", reason: "usage-limit", detail: "limit" },
    });
    const sum = await runLoop(s.deps, input(["a", "b"]));
    expect(sum.stopReason).toBe("usage-limit");
    expect(s.ran).toEqual(["a"]);
    expect(sum.usage.cards).toBe(0);
    expect(s.events.some((e) => e.type === "usage-warning")).toBe(true);
    expect(sum.state.cards[0]?.status).toBe("running");
  });

  it("infrastructure holds never stop the run: each card is retried once, then held alone", async () => {
    const s = setup({
      a: [held("push-failed"), held("push-failed")],
      b: [held("worktree-failed"), merged],
    });
    const sum = await runLoop(s.deps, input(["a", "b", "c"]));
    expect(sum.stopReason).toBe("complete");
    expect(s.ran).toEqual(["a", "a", "b", "b", "c"]);
    expect(sum.cards.map((c) => c.outcome.kind)).toEqual([
      "held",
      "merged",
      "merged",
    ]);
    expect(sum.state.cards[0]?.retries).toBe(1);
    expect(sum.state.cards[0]?.recovered).toContain(
      "dropped the card's worktree and branch",
    );
  });

  it("only infrastructure holds are retried; card-level holds are not", async () => {
    const s = setup({
      a: held("review-blocked"),
      b: held("checks-failed-twice"),
      c: held("stop-and-ask"),
    });
    const sum = await runLoop(s.deps, input(["a", "b", "c"]));
    expect(sum.stopReason).toBe("complete");
    expect(s.ran).toEqual(["a", "b", "c"]);
  });

  it("a refused card is a question; machine preflight trouble is recovered once, then holds only its card", async () => {
    const s = setup(
      {},
      { pf: (n) => (n === 1 ? fail("card") : { ok: true, results: [] }) },
    );
    const sum = await runLoop(s.deps, input(["a", "b"]));
    expect(s.ran).toEqual(["b"]);
    expect(sum.cards[0]?.outcome).toMatchObject({
      kind: "held",
      reason: "card-refused",
    });
    let calls = 0;
    const t = setup(
      {},
      {
        pf: () => {
          calls += 1;
          return fail("drive");
        },
      },
    );
    const sum2 = await runLoop(t.deps, input(["a", "b", "c"]));
    expect(sum2.stopReason).toBe("complete");
    expect(t.ran).toEqual([]);
    expect(calls).toBe(6);
    expect(sum2.cards.every((c) => c.outcome.kind === "held")).toBe(true);
  });

  it("emits question for stop-and-ask and does not clean up a PR card", async () => {
    const s = setup({
      a: held("stop-and-ask"),
      b: { kind: "pr-opened", url: "u" },
    });
    const sum = await runLoop(s.deps, input(["a", "b"]));
    expect(s.events.some((e) => e.type === "question")).toBe(true);
    expect(sum.cards[1]?.cleanup).toBeUndefined();
  });

  it("a throwing listener does not break the run", async () => {
    const s = setup({});
    s.deps.emit = () => {
      throw new Error("boom");
    };
    const sum = await runLoop(s.deps, input(["a"]));
    expect(sum.stopReason).toBe("complete");
  });
});

describe("local records (refit 4.19)", () => {
  it("a run of two cards writes two metrics lines and an events file that parses", async () => {
    const s = setup({});
    s.deps.store = {
      ...s.mem.store,
      appendText: (p, t) => {
        s.mem.files.set(p, (s.mem.files.get(p) ?? "") + t);
        return Promise.resolve();
      },
    };
    await runLoop(s.deps, input(["a", "b"]));
    const parse = (p: string) =>
      (s.mem.files.get(p) ?? "")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as { id?: string; type?: string });
    const cards = parse(join(repo, ".rachetari/metrics/cards.ndjson"));
    expect(cards.map((c) => c.id)).toEqual(["a", "b"]);
    const events = parse(join(repo, ".rachetari/events.ndjson"));
    expect(events.at(-1)?.type).toBe("run-stopped");
    expect(events.filter((e) => e.type === "merged")).toHaveLength(2);
  });
});

describe("crash safety", () => {
  it("writes state before the card runs and the report before cleanup", async () => {
    const s = setup({});
    const snapshots: Array<{ step?: string | undefined; status: string }> = [];
    const statePath = `${repo}/.rachetari/run.json`;
    const store: StateStore = {
      writeAtomic(p, t) {
        if (p === statePath) {
          const c = (
            JSON.parse(t) as { cards: Array<{ step?: string; status: string }> }
          ).cards[0]!;
          snapshots.push({ step: c.step, status: c.status });
        }
        return s.mem.store.writeAtomic(p, t);
      },
      readText: s.mem.store.readText,
    };
    s.deps.store = store;
    await runLoop(s.deps, input(["a"]));
    expect(snapshots.map((x) => x.step)).toEqual([
      undefined, // initial
      "run",
      "report",
      "cleanup",
      "done",
      "done", // final
    ]);
    expect(s.mem.files.get(`${repo}/.rachetari/run-report.md`)).toContain(
      "merged (m1)",
    );
  });

  it("the report holds the merge even if the process dies at cleanup", async () => {
    const s = setup({});
    s.deps.pipeline = {
      ...s.deps.pipeline,
      git: {
        run: (a, c) =>
          has(a, "worktree", "prune")
            ? Promise.reject(new Error("killed"))
            : s.git.git.run(a, c),
      },
    };
    await expect(runLoop(s.deps, input(["a"]))).rejects.toThrow("killed");
    expect(s.mem.files.get(`${repo}/.rachetari/run-report.md`)).toContain(
      "merged (m1)",
    );
    const st = parseRunState(s.mem.files.get(`${repo}/.rachetari/run.json`))!;
    expect(st.cards[0]).toMatchObject({ status: "running", step: "cleanup" });
  });

  it("resume finishes a card left at cleanup without running it again", async () => {
    const s = setup({});
    const st = parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 1, reviewableLines: 4 },
        cards: [
          {
            card: card("a"),
            status: "running",
            step: "cleanup",
            outcome: merged,
          },
          { card: card("b"), status: "pending" },
        ],
      }),
    )!;
    const sum = await resume(s.deps, input(["a", "b"]), st);
    expect(s.ran).toEqual(["b"]);
    expect(sum.cards[0]?.cleanup?.status).toBe("cleaned");
    expect(sum.usage.cards).toBe(2);
  });

  it("resume restarts an unmerged card from a fresh builder after discarding its worktree", async () => {
    const wt = worktreePath(repo, "a");
    const g = fakeGit([
      [(a) => has(a, "log"), { stdout: "" }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "worktree", "list"), { stdout: `worktree ${wt}\n` }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
    ]);
    const s = setup({}, { git: g });
    const st = parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 0, reviewableLines: 0 },
        cards: [{ card: card("a"), status: "running", step: "run" }],
      }),
    )!;
    await resume(s.deps, input(["a"]), st);
    const cmds = g.calls.map((c) => c.args.join(" "));
    const discard = cmds.indexOf(`worktree remove --force ${wt}`);
    expect(discard).toBeGreaterThanOrEqual(0);
    expect(cmds).toContain("branch -D card/a");
    expect(s.ran).toEqual(["a"]);
  });

  it("resume treats a card already merged to develop as merged, not re-run", async () => {
    const g = fakeGit([
      [(a) => has(a, "log"), { stdout: "sha9\n" }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
    ]);
    const s = setup({}, { git: g });
    const st = parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 0, reviewableLines: 0 },
        cards: [{ card: card("a"), status: "running", step: "run" }],
      }),
    )!;
    const sum = await resume(s.deps, input(["a"]), st);
    expect(s.ran).toEqual([]);
    expect(sum.cards[0]?.outcome).toEqual({ kind: "merged", sha: "sha9" });
  });

  it("leaves the card's own file out of its lines, so writing evidence costs no review budget", async () => {
    const own = card("a").cardPath;
    const g = fakeGit([
      [(a) => has(a, "log"), { stdout: "sha9\n" }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
      [
        (a) => has(a, "diff", "--numstat"),
        { stdout: `2\t2\tsrc/a.ts\n77\t0\t${own}\n` },
      ],
    ]);
    const s = setup({}, { git: g });
    const st = parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 0, reviewableLines: 0 },
        cards: [{ card: card("a"), status: "running", step: "run" }],
      }),
    )!;
    const sum = await resume(s.deps, input(["a"]), st);
    expect(sum.state.cards[0]?.lines).toBe(4);
    expect(sum.usage.reviewableLines).toBe(4);
  });

  it("resume counts the lines of a card the crashed run had already merged", async () => {
    const g = fakeGit([
      [(a) => has(a, "log"), { stdout: "sha9\n" }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
      [(a) => has(a, "diff", "--numstat"), { stdout: "40\t2\tsrc/a.ts\n" }],
    ]);
    const s = setup({}, { git: g });
    const st = parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 0, reviewableLines: 0 },
        cards: [{ card: card("a"), status: "running", step: "run" }],
      }),
    )!;
    const sum = await resume(s.deps, input(["a"]), st);
    expect(sum.state.cards[0]?.lines).toBe(42);
    expect(sum.usage.reviewableLines).toBe(42);
    const diff = g.calls.find((c) => c.args[1] === "--numstat");
    expect(diff?.args).toEqual(["diff", "--numstat", "sha9^1", "sha9"]);
  });

  it("resume skips cards that are done", async () => {
    const s = setup({});
    const first = await runLoop(
      s.deps,
      input(["a", "b"], { limits: { maxCards: 1 } }),
    );
    expect(first.stopReason).toBe("card-cap");
    s.ran.length = 0;
    const sum = await resume(s.deps, input(["a", "b"]), first.state);
    expect(s.ran).toEqual(["b"]);
    expect(sum.stopReason).toBe("complete");
  });
});

describe("file store and report", () => {
  it("writes atomically (no temp file left) and reads back; missing reads undefined", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rach-store-"));
    const store = createFileStore();
    const p = join(dir, "sub", "run.json");
    expect(await store.readText(p)).toBeUndefined();
    await store.writeAtomic(p, "one");
    await store.writeAtomic(p, "two");
    expect(await readFile(p, "utf8")).toBe("two");
    const { readdir } = await import("node:fs/promises");
    expect(await readdir(join(dir, "sub"))).toEqual(["run.json"]);
  });

  it("parseRunState rejects junk", () => {
    expect(parseRunState("{")).toBeUndefined();
    expect(parseRunState('{"v":2}')).toBeUndefined();
    expect(parseRunState(undefined)).toBeUndefined();
  });

  it("renderReport lists every card that has an outcome", () => {
    const text = renderReport({
      v: 1,
      runId: "r",
      startedAt: 0,
      status: "stopped",
      stopReason: "card-cap",
      usage: { cards: 1, reviewableLines: 4 },
      cards: [
        { card: card("a"), status: "done", outcome: merged },
        { card: card("b"), status: "pending" },
      ],
    });
    expect(text).toContain("## a");
    expect(text).not.toContain("## b");
    expect(text).toContain("stopped (card-cap)");
  });
});

describe("resume re-pushes a local-only develop merge (4.9)", () => {
  const state = () =>
    parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 1, reviewableLines: 4 },
        cards: [
          {
            card: card("a"),
            status: "running",
            step: "cleanup",
            outcome: merged,
          },
          { card: card("b"), status: "pending" },
        ],
      }),
    )!;
  const localOnly = (extra: Parameters<typeof fakeGit>[0] = []) =>
    fakeGit([
      ...extra,
      [
        (a) =>
          a[0] === "merge-base" && a[2] === "m1" && a[3] === "origin/develop",
        { code: 1 },
      ],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
    ]);

  it("pushes develop, then continues with cleanup and the next card", async () => {
    const g = localOnly();
    const s = setup({}, { git: g });
    const sum = await resume(s.deps, input(["a", "b"]), state());
    const c = g.calls.map((x) => x.args.join(" "));
    expect(c).toContain("push origin develop");
    expect(c.indexOf("push origin develop")).toBeLessThan(
      c.indexOf("worktree prune"),
    );
    expect(sum.cards[0]?.cleanup?.status).toBe("cleaned");
    expect(s.ran).toEqual(["b"]);
  });

  it("pushes a low card that merged here but whose push failed, without judging it again", async () => {
    const g = localOnly([
      [(a) => a[0] === "log" && a.includes("--merges"), { stdout: "m1\n" }],
    ]);
    const s = setup({}, { git: g });
    const st = state();
    st.cards = [
      { card: card("a"), status: "running", step: "pre-checked" },
      st.cards[1]!,
    ];
    const sum = await resume(s.deps, input(["a", "b"]), st);
    expect(g.calls.map((x) => x.args.join(" "))).toContain(
      "push origin develop",
    );
    expect(sum.cards[0]?.outcome).toMatchObject({ kind: "merged" });
    expect(s.ran).toEqual(["b"]);
  });

  it("holds the run, pushes nothing and runs no card when origin/develop diverged", async () => {
    const g = localOnly([
      [(a) => a[0] === "merge-base" && a[2] === "origin/develop", { code: 1 }],
    ]);
    const s = setup({}, { git: g });
    const sum = await resume(s.deps, input(["a", "b"]), state());
    expect(sum.stopReason).toBe("develop-hold");
    expect(g.calls.some((x) => x.args[0] === "push")).toBe(false);
    expect(s.ran).toEqual([]);
    expect(sum.cards[0]?.cleanup?.status).toBe("paused");
    expect(sum.state.cards[0]).toMatchObject({
      status: "running",
      step: "cleanup",
    });
  });

  it("refuses to push when the base is not develop", async () => {
    const g = localOnly();
    const s = setup({}, { git: g });
    const inp = { ...input(["a", "b"]), base: "staging" };
    const sum = await resume(s.deps, inp, state());
    expect(sum.stopReason).toBe("develop-hold");
    expect(g.calls.some((x) => x.args[0] === "push")).toBe(false);
  });
});

describe("runLoop outcome classes (dinner test)", () => {
  const dep = (id: string, ...on: string[]): LoopCard => ({
    ...card(id),
    dependsOn: on,
  });
  const run = (s: ReturnType<typeof setup>, cards: LoopCard[], over = {}) =>
    runLoop(s.deps, { ...input([]), cards, ...over });

  it("a question holds its card and every card under it; independent cards still run", async () => {
    const s = setup({ a: held("stop-and-ask") });
    const sum = await run(s, [
      card("a"),
      dep("b", "a"),
      dep("c", "b"),
      card("d"),
    ]);
    expect(s.ran).toEqual(["a", "d"]);
    expect(sum.cards.map((c) => c.outcome)).toMatchObject([
      { reason: "stop-and-ask" },
      {
        reason: "parent-held",
        detail: "depends on a, which is held (question)",
      },
      { reason: "parent-held" },
      { kind: "merged" },
    ]);
    const q = s.mem.files.get("/r/app/.rachetari/questions.md") ?? "";
    expect(q).toContain("## a · stop-and-ask");
    expect(q).toContain("Unblocks: a, b, c");
    expect(q).not.toContain("## d");
  });

  it("runs a card after the cards it depends on, whatever the given order", async () => {
    const s = setup({});
    await run(s, [dep("b", "a"), card("a")]);
    expect(s.ran).toEqual(["a", "b"]);
  });

  it("a PR-opened parent is not merged: the child waits", async () => {
    const s = setup({ a: { kind: "pr-opened", url: "u" } });
    const sum = await run(s, [card("a"), dep("b", "a")]);
    expect(s.ran).toEqual(["a"]);
    expect(sum.cards[1]?.outcome).toMatchObject({
      reason: "parent-held",
      detail: "depends on a, which has a PR open, not merged",
    });
  });

  it("a dependency outside the run must already be merged into the base", async () => {
    const notMerged = fakeGit([
      [(a) => a[0] === "cat-file", { code: 1 }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
    ]);
    const s = setup({}, { git: notMerged });
    const sum = await run(s, [dep("b", "T-0001")]);
    expect(s.ran).toEqual([]);
    expect(sum.cards[0]?.outcome).toMatchObject({ reason: "parent-held" });
    const merged1 = fakeGit([
      [
        (a) => a[0] === "log" && a.some((x) => x.includes("card/T-0001")),
        { stdout: "abc\n" },
      ],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
    ]);
    const t = setup({}, { git: merged1 });
    await run(t, [dep("b", "T-0001")]);
    expect(t.ran).toEqual(["b"]);
  });

  it("only delivered cards count against the card budget", async () => {
    const s = setup({ a: held("review-blocked"), b: held("stop-and-ask") });
    const sum = await runLoop(
      s.deps,
      input(["a", "b", "c", "d"], { limits: { maxCards: 1 } }),
    );
    expect(s.ran).toEqual(["a", "b", "c"]);
    expect(sum.stopReason).toBe("card-cap");
    expect(sum.usage.cards).toBe(1);
    expect(sum.usage.reviewableLines).toBe(4);
  });

  it("a dirty main checkout is stashed under a named entry, then the card runs", async () => {
    const s = setup(
      {},
      {
        pf: (n) =>
          n === 1 ? fail("clean-checkout") : { ok: true, results: [] },
      },
    );
    const sum = await runLoop(s.deps, input(["a"]));
    expect(s.ran).toEqual(["a"]);
    const stash = s.git.calls.find((c) => c.args[0] === "stash");
    expect(stash?.args).toContain(`rachetari ${sum.state.runId} before a`);
    expect(stash?.args).toContain(":(exclude).rachetari");
    expect(sum.state.cards[0]?.recovered?.join(" ")).toContain("stashed");
    // Owner decision (PR #128, Q1): the stash is listed in the question list.
    const q = s.mem.files.get("/r/app/.rachetari/questions.md") ?? "";
    expect(q).toContain("## Stashed for you");
    expect(q).toContain(`rachetari ${sum.state.runId} before a`);
  });

  it("stops what a card left running, by pid, and checks its port is free", async () => {
    const wt = worktreePath(repo, "a");
    let live = [
      { pid: 1, ppid: 0, cmd: "explorer.exe" },
      { pid: 2, ppid: 1, cmd: "node owner-server.js" },
    ];
    const killed: number[] = [];
    const procs = {
      processes: () => Promise.resolve(live),
      listeners: () =>
        Promise.resolve(
          live.some((p) => p.pid === 60)
            ? [
                { pid: 60, port: 5173 },
                { pid: 2, port: 3000 },
              ]
            : [{ pid: 2, port: 3000 }],
        ),
      killTree: (pid: number) => {
        killed.push(pid);
        live = live.filter((p) => p.pid !== pid);
        return Promise.resolve();
      },
    };
    const s = setup({});
    s.deps.procs = procs;
    const inner = s.deps.runCardFn!;
    s.deps.runCardFn = (d, i) => {
      // The card starts a dev server from its worktree and a stray from the owner's.
      live = [
        ...live,
        { pid: 60, ppid: 59, cmd: `node ${wt}/node_modules/vite/bin/vite.js` },
        { pid: 70, ppid: 1, cmd: "node unrelated.js" },
      ];
      return inner(d, i);
    };
    const sum = await runLoop(s.deps, input(["a"]));
    expect(killed).toEqual([60]);
    expect(sum.state.cards[0]?.leftovers).toEqual([
      {
        pid: 60,
        ports: [5173],
        cmd: expect.stringContaining("vite") as string,
      },
    ]);
    expect(sum.state.cards[0]?.sweep).toEqual({
      killed: 1,
      stillRunning: [],
      busyPorts: [],
    });
    expect(live.map((p) => p.pid)).toEqual([1, 2, 70]);
  });

  it("measures free RAM while a card runs and makes the next preflight need that much", async () => {
    const seen: Array<number | undefined> = [];
    let free = 9;
    const s = setup({});
    s.deps.preflight = {
      os: { freeRamGb: () => (free -= 1.5) },
    } as unknown as LoopDeps["preflight"];
    s.deps.preflightFn = (i) => {
      seen.push(i.usage.agentRamGb);
      return Promise.resolve({ ok: true, results: [] });
    };
    await runLoop(s.deps, input(["a", "b"]));
    expect(seen[0]).toBeUndefined();
    expect(seen[1]).toBeCloseTo(1.5);
  });

  it("the report counts holds by class, zeros included", async () => {
    const s = setup({ a: held("stop-and-ask"), b: held("review-blocked") });
    await run(s, [card("a"), dep("x", "a"), card("b"), card("c")]);
    const report = s.mem.files.get("/r/app/.rachetari/run-report.md") ?? "";
    expect(report).toContain(
      "Holds by class: infra 0 · check 0 · review 1 · scope 0 · question 1 · blocked 1",
    );
    expect(report).toContain("Cards delivered: 1");
  });
});

describe("runLoop merge-only retry", () => {
  it("a reviewed low card whose merge met a dirty checkout is merged again alone, not rebuilt", async () => {
    let status = " M owner.txt\n";
    const g = fakeGit([
      [
        (a) => a[0] === "status",
        () => {
          const s = status;
          return { stdout: s };
        },
      ],
      [(a) => a[0] === "stash", () => ((status = ""), {})],
      [(a) => has(a, "rev-parse", "--abbrev-ref"), { stdout: "develop\n" }],
      [(a) => has(a, "rev-parse"), { stdout: "tip\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
      [(a) => has(a, "diff", "--numstat"), { stdout: "3\t1\tsrc/a.ts\n" }],
    ]);
    const s = setup(
      {
        a: {
          kind: "held",
          reason: "develop-not-checked-out",
          detail: "main checkout has uncommitted changes, first:  M owner.txt",
        },
      },
      { git: g },
    );
    const sum = await runLoop(s.deps, input(["a"]));
    expect(s.ran).toEqual(["a"]);
    expect(sum.cards[0]?.outcome.kind).toBe("merged");
    expect(s.git.calls.some((c) => c.args.includes("--no-ff"))).toBe(true);
    expect(sum.state.cards[0]?.recovered?.join(" ")).toContain("stashed");
    expect(sum.usage.cards).toBe(1);
  });

  it("counts a merged card's lines from its merge commit, not the emptied base...card range", async () => {
    const s = setup({});
    await runLoop(s.deps, input(["a"]));
    const diff = s.git.calls.find((c) => c.args[1] === "--numstat");
    expect(diff?.args).toEqual(["diff", "--numstat", "m1^1", "m1"]);
  });
});
