import { describe, expect, it } from "vitest";

import type { RunState } from "@arynbht/rachetari-runner";

import { runStatus, statusText } from "./status.js";

const card = (id: string) => ({
  cardId: id,
  cardPath: `cards/${id}.md`,
  cardText: "",
  filesInScope: ["src/"],
  gate: "low" as const,
});

const state: RunState = {
  v: 1,
  runId: "run-7",
  startedAt: 0,
  status: "running",
  usage: { cards: 1, reviewableLines: 12 },
  cards: [
    {
      card: card("T-1"),
      status: "done",
      step: "done",
      outcome: { kind: "merged", sha: "abcdef123" },
      costUsd: 0.5,
    },
    { card: card("T-2"), status: "running", step: "run" },
    { card: card("T-3"), status: "pending" },
  ],
};

const events = [
  {
    t: "2026-12-21T09:00:00.000Z",
    run: "run-7",
    type: "merged",
    cardId: "T-1",
    sha: "abcdef123",
  },
  {
    t: "2026-12-21T09:01:00.000Z",
    run: "run-7",
    type: "agent-started",
    cardId: "T-2",
    role: "builder",
  },
  {
    t: "2026-12-21T08:00:00.000Z",
    run: "older",
    type: "held",
    cardId: "T-3",
    reason: "x",
    detail: "y",
  },
]
  .map((e) => JSON.stringify(e))
  .join("\n");

describe("rachetari status (refit 4.20)", () => {
  it("prints one line per card: where it is, merge or PR, cost, last event of this run", () => {
    const text = statusText(state, `${events}\nnot json\n`, 5 * 60_000);
    expect(text).toContain(
      "run run-7: running, started 5 min ago, 1 delivered, 12 lines",
    );
    expect(text).toMatch(
      /T-1\s+low\s+merged abcdef1\s+\$0\.50\s+last: merged abcdef123 \(09:00:00\)/,
    );
    expect(text).toMatch(
      /T-2\s+low\s+run\s+last: builder started \(09:01:00\)/,
    );
    expect(text).toMatch(/T-3\s+low\s+waiting\n/);
  });

  it("shows every card being worked on, each at its own step", () => {
    const at = (id: string, step: "run" | "pre-checked") =>
      ({ card: card(id), status: "running", step }) as const;
    const cards = [
      at("T-1", "run"),
      at("T-2", "pre-checked"),
      at("T-3", "run"),
    ];
    const text = statusText({ ...state, cards }, events, 0);
    expect(text).toMatch(/T-1\s+low\s+run\s/);
    expect(text).toMatch(/T-2\s+low\s+pre-checked\s/);
    expect(text).toMatch(/T-3\s+low\s+run\n/);
  });

  it("says so when there is no run", () => {
    expect(statusText(undefined, undefined, 0)).toContain("no run yet");
  });

  it("says a run crashed when its runner is gone, and stops watching it (F45)", async () => {
    const shown = async (alive: boolean, flags: { json?: boolean }) => {
      let text = "";
      await runStatus(
        "/r",
        { watch: !alive, ...flags },
        {
          readText: (p) =>
            Promise.resolve(
              p.endsWith("run.json")
                ? JSON.stringify(state)
                : p.endsWith("run-procs.json")
                  ? JSON.stringify({
                      v: 1,
                      runner: { pid: 7, at: 0 },
                      children: [],
                    })
                  : undefined,
            ),
          out: (t) => (text += t),
          wait: () => Promise.reject(new Error("still watching")),
          now: () => 0,
          alive: (pid) => alive && pid === 7,
        },
      );
      return text;
    };
    expect(await shown(false, {})).toContain(
      "run run-7: crashed (its runner, pid 7",
    );
    expect(JSON.parse(await shown(false, { json: true }))).toMatchObject({
      runId: "run-7",
      crashed: true,
    });
    expect(await shown(true, {})).toContain("run run-7: running,");
  });

  it("--watch redraws on change and stops when the run ends", async () => {
    const out: string[] = [];
    const states = [state, state, { ...state, status: "complete" as const }];
    let reads = 0;
    const code = await runStatus(
      "/r",
      { watch: true },
      {
        readText: (p) =>
          Promise.resolve(
            p.endsWith("run.json")
              ? JSON.stringify(states[Math.min(reads++, 2)])
              : undefined,
          ),
        out: (t) => out.push(t),
        wait: () => Promise.resolve(),
        now: () => 0,
        alive: () => true,
      },
    );
    expect(code).toBe(0);
    expect(out).toHaveLength(2);
    expect(out[1]).toContain("run run-7: complete");
  });
});
