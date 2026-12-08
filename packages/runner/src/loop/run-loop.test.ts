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
  config: { riskPaths: {} },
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
          n === 2 ? fail("review-budget") : { ok: true, results: [] },
      },
    );
    const sum = await runLoop(s.deps, input(["a", "b", "c"]));
    expect(sum.stopReason).toBe("review-budget");
    expect(s.ran).toEqual(["a"]);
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

  it("stops after two infrastructure holds in a row, not after one", async () => {
    const s = setup({ a: held("push-failed"), b: held("push-failed") });
    const sum = await runLoop(s.deps, input(["a", "b", "c"]));
    expect(sum.stopReason).toBe("infra-holds");
    expect(s.ran).toEqual(["a", "b"]);
  });

  it("a card-level hold or a merge in between resets the infrastructure count", async () => {
    const s = setup({
      a: held("push-failed"),
      b: held("review-blocked"),
      c: held("push-failed"),
    });
    const sum = await runLoop(s.deps, input(["a", "b", "c"]));
    expect(sum.stopReason).toBe("complete");
    expect(s.ran).toEqual(["a", "b", "c"]);
  });

  it("holds a card whose own preflight fails and goes on; two machine failures stop", async () => {
    const s = setup(
      {},
      { pf: (n) => (n === 1 ? fail("card") : { ok: true, results: [] }) },
    );
    const sum = await runLoop(s.deps, input(["a", "b"]));
    expect(s.ran).toEqual(["b"]);
    expect(sum.cards[0]?.outcome).toMatchObject({
      kind: "held",
      reason: "preflight",
    });
    const t = setup({}, { pf: () => fail("drive") });
    const sum2 = await runLoop(t.deps, input(["a", "b", "c"]));
    expect(sum2.stopReason).toBe("infra-holds");
    expect(t.ran).toEqual([]);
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
