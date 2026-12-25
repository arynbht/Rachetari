import { describe, expect, it } from "vitest";

import { createRecords, recordPaths } from "./records.js";
import type { CardState, StateStore } from "./types.js";

function memStore() {
  const files = new Map<string, string>();
  const store: StateStore = {
    writeAtomic: (p, t) => {
      files.set(p, t);
      return Promise.resolve();
    },
    readText: (p) => Promise.resolve(files.get(p)),
    appendText: (p, t) => {
      files.set(p, (files.get(p) ?? "") + t);
      return Promise.resolve();
    },
  };
  return { store, files };
}

const lines = (text: string | undefined) =>
  (text ?? "")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

const card = (id: string, extra: Partial<CardState> = {}): CardState => ({
  card: {
    cardId: id,
    cardPath: `cards/${id}.md`,
    cardText: "",
    filesInScope: ["src/"],
    gate: "low",
  },
  status: "done",
  ...extra,
});

describe("local run records (refit 4.19)", () => {
  it("appends every event with its time and run id", async () => {
    let t = Date.UTC(2026, 11, 21, 9);
    const { store, files } = memStore();
    const r = createRecords({
      store,
      repoPath: "/r",
      runId: "run-1",
      now: () => t,
    });
    r.event({ type: "card-started", cardId: "a" });
    t += 1000;
    r.event({ type: "run-stopped", reason: "complete" });
    await r.flush();
    const ev = lines(files.get(recordPaths("/r").events));
    expect(ev).toEqual([
      {
        t: "2026-12-21T09:00:00.000Z",
        run: "run-1",
        type: "card-started",
        cardId: "a",
      },
      {
        t: "2026-12-21T09:00:01.000Z",
        run: "run-1",
        type: "run-stopped",
        reason: "complete",
      },
    ]);
  });

  it("writes a metrics line per delivered card in format v1, with agents, checks and verdict", async () => {
    let t = Date.UTC(2026, 11, 21, 9);
    const { store, files } = memStore();
    const r = createRecords({
      store,
      repoPath: "/r",
      runId: "run-1",
      now: () => t,
    });
    r.event({ type: "card-started", cardId: "a" });
    r.event({
      type: "agent-finished",
      cardId: "a",
      role: "builder",
      kind: "ok",
      costUsd: 0.25,
    });
    r.event({
      type: "check-finished",
      cardId: "a",
      ok: false,
      failed: ["tests"],
    });
    r.event({ type: "check-finished", cardId: "a", ok: true, failed: [] });
    r.event({
      type: "agent-finished",
      cardId: "a",
      role: "reviewer",
      kind: "ok",
      costUsd: 0.5,
    });
    r.event({ type: "verdict", cardId: "a", approved: true, blocking: 0 });
    t += 60_000;
    r.delivered(
      card("a", {
        outcome: { kind: "pr-opened", url: "https://github.com/o/r/pull/42" },
        costUsd: 0.75,
        lines: 12,
        fixRounds: 1,
      }),
    );
    await r.flush();
    const [m] = lines(files.get(recordPaths("/r").cards));
    expect(m).toMatchObject({
      v: 1,
      kind: "card",
      id: "a",
      pr: 42,
      start: "2026-12-21T09:00:00.000Z",
      end: "2026-12-21T09:01:00.000Z",
      mine: null,
      cost_usd: 0.75,
      agents: {
        builder: { cost_usd: 0.25, usage: null },
        reviewer: { cost_usd: 0.5, usage: null },
      },
      lines: 12,
      checks: ["checks failed: tests", "checks: ok"],
      fix_rounds: 1,
      verdict: "pass",
      outcome: "pr-opened",
      run: "run-1",
    });
  });

  it("keeps no records when the store cannot append", async () => {
    const files = new Map<string, string>();
    const store: StateStore = {
      writeAtomic: () => Promise.resolve(),
      readText: () => Promise.resolve(undefined),
    };
    const r = createRecords({
      store,
      repoPath: "/r",
      runId: "x",
      now: () => 0,
    });
    r.event({ type: "card-started", cardId: "a" });
    r.delivered(card("a", { outcome: { kind: "merged", sha: "s" } }));
    await expect(r.flush()).resolves.toBeUndefined();
    expect(files.size).toBe(0);
  });

  it("a failing append never breaks the run", async () => {
    const store: StateStore = {
      writeAtomic: () => Promise.resolve(),
      readText: () => Promise.resolve(undefined),
      appendText: () => Promise.reject(new Error("disk full")),
    };
    const r = createRecords({
      store,
      repoPath: "/r",
      runId: "x",
      now: () => 0,
    });
    r.event({ type: "card-started", cardId: "a" });
    await expect(r.flush()).resolves.toBeUndefined();
  });
});
