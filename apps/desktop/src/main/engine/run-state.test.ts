// The runner's run.json and events.ndjson as the Now and Tasks tabs show them.
import { rmSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { kitFixture, type KitFixture } from "../../../test/kit-fixture";
import {
  eventLine,
  planCards,
  runJson,
  type RunCardSpec,
  writeRun,
} from "../../../test/run-fixture";
import {
  FULL_READ_EVERY,
  type KitEvent,
  type KitSnapshot,
  readKit,
  watchRepo,
} from "../kit/watch";
import { needsYouItems, nowState } from "./now";
import { saveRunAnswer } from "./run-answer";
import { taskItems } from "./tasks";

const at = (min: number) =>
  new Date(Date.parse("2026-12-25T02:00:00Z") + min * 60_000).toISOString();
const card = (id: string, over: Partial<RunCardSpec> = {}): RunCardSpec => ({
  id,
  title: `feat: ${id}`,
  ...over,
});
const held = (reason: string, detail: string) => ({
  state: "done" as const,
  step: "done",
  outcome: { kind: "held", reason, detail },
});

let fx: KitFixture;
beforeAll(() => {
  fx = kitFixture();
  planCards(
    fx,
    ["T-0201", "T-0202", "T-0203", "T-0204", "T-0205", "T-0206"].map((id) =>
      card(id),
    ),
  );
}, 60_000);
afterAll(() => fx.remove());

async function kit(run: string | null, events: string | null) {
  writeRun(fx.repo, { run, events });
  return readKit(fx.repo);
}
const now = (s: KitSnapshot) => nowState(fx.repo, s, true, null);
const item = (s: KitSnapshot, id: string) =>
  taskItems(s).find((i) => i.id === id);

describe("a run in progress", { timeout: 30_000 }, () => {
  it("shows each card's step, cost and last event, on both tabs", async () => {
    const s = await kit(
      runJson([
        card("T-0201", { state: "running", step: "run" }),
        card("T-0202", { state: "running", step: "run" }),
        card("T-0203", { state: "running", step: "pre-checked" }),
        card("T-0204", {
          state: "done",
          step: "done",
          outcome: { kind: "pr-opened", url: "https://x.test/r/pull/12" },
          costUsd: 1.5,
        }),
        card("T-0205", { dependsOn: ["T-0201"] }),
      ]),
      [
        eventLine(at(0), "agent-started", "T-0201", { role: "x" }, "run-0"),
        eventLine(at(0), "held", "T-0205", { reason: "parent-held" }),
        eventLine(at(1), "card-started", "T-0201"),
        eventLine(at(2), "agent-started", "T-0201", { role: "builder" }),
        eventLine(at(3), "card-started", "T-0202"),
        eventLine(at(4), "agent-finished", "T-0202", {
          role: "builder",
          kind: "ok",
          costUsd: 0.25,
        }),
        eventLine(at(5), "check-finished", "T-0202", {
          ok: false,
          failed: ["tests"],
        }),
        eventLine(at(6), "agent-started", "T-0202", { role: "builder" }),
        eventLine(at(7), "check-finished", "T-0203", { ok: true, failed: [] }),
        eventLine(at(8), "agent-started", "T-0203", { role: "reviewer" }),
      ].join(""),
    );
    const run = now(s).run;
    expect(run).toMatchObject({
      status: "running",
      startedAt: at(0),
      lastEventAt: at(8),
      delivered: 1,
      costUsd: 1.75,
    });
    expect(run?.cards.map((c) => [c.id, c.step, c.label])).toEqual([
      ["T-0201", "building", "Building"],
      ["T-0202", "building", "Fixing"],
      ["T-0203", "review", "In review"],
      ["T-0204", "pr", "PR open"],
      ["T-0205", "waiting", "Waiting for T-0201"],
    ]);
    expect(run?.cards[1]).toMatchObject({
      title: "feat: T-0202",
      costUsd: 0.25,
      last: { at: at(6), text: "builder started" },
    });

    // Waiting again on a resumed run: its old hold isn't news.
    expect(run?.cards[4]?.last).toBeNull();

    expect(item(s, "T-0201")).toMatchObject({
      column: "progress",
      run: { step: "building" },
    });
    expect(item(s, "T-0203")?.column).toBe("progress");
    expect(item(s, "T-0204")).toMatchObject({ column: "pr", pr: 12 });
    expect(item(s, "T-0205")?.column).toBe("ready");
    expect(item(s, "T-0206")).toMatchObject({ column: "ready", run: null });
  });

  it("puts a held card and a builder's question under Needs you, not the cards behind them", async () => {
    const s = await kit(
      runJson([
        card("T-0201", held("builder-question", "Round up or down?")),
        card("T-0202", held("checks-failed-twice", "tests failed\nlog tail")),
        card("T-0203", {
          dependsOn: ["T-0202"],
          ...held("parent-held", "depends on T-0202, which is held (check)"),
        }),
      ]),
      eventLine(at(3), "held", "T-0202", { reason: "x", detail: "y" }),
    );
    const mine = needsYouItems(s).filter((n) => n.id.startsWith("T-02"));
    expect(mine.map((n) => [n.id, n.kind])).toEqual([
      ["T-0201", "question"],
      ["T-0202", "run-held"],
    ]);
    const [asked, broke] = mine;
    expect(asked?.why).toBe("Round up or down?");
    expect(asked?.todo).toContain(".rachetari/questions.md");
    expect(asked?.todo).toContain("rachetari run --resume");
    expect(broke?.why).toContain("checks failed twice: tests failed");
    expect(broke?.why).not.toContain("log tail");
    expect(broke?.why).toContain("T-0203 waits on it");
    expect(broke?.todo).toContain(".rachetari/run-report.md");
    expect(item(s, "T-0201")).toMatchObject({
      column: "blocked",
      needs: [{ kind: "question", label: "Builder's question" }],
    });
    expect(item(s, "T-0203")).toMatchObject({ column: "blocked", needs: [] });
  });

  it("an answered question stops waiting on the owner until the run has ended", async () => {
    const asked = [card("T-0201", held("builder-question", "Up or down?"))];
    writeRun(fx.repo, { run: runJson(asked) });
    const saved = await saveRunAnswer(fx.repo, {
      cardId: "T-0201",
      question: "Up or down?",
      answer: { text: "Up.", files: [] },
    });
    expect(saved).toEqual({ ok: true });
    const mine = (s: KitSnapshot) =>
      needsYouItems(s).filter((n) => n.id === "T-0201");

    const going = await kit(runJson(asked), null);
    expect(mine(going)).toEqual([]);
    expect(item(going, "T-0201")?.run).toMatchObject({
      answer: "Up.",
      label: "Answered",
    });

    const ended = await kit(runJson(asked, { status: "complete" }), null);
    expect(mine(ended)).toMatchObject([
      {
        kind: "question",
        answered: true,
        todo: expect.stringContaining("rachetari run --resume --go"),
      },
    ]);
    expect(item(ended, "T-0201")?.needs[0]?.label).toBe(
      "Answered: resume the run",
    );
    rmSync(join(fx.repo, ".rachetari/questions.md"));
  });

  it("still shows the run once it has ended", async () => {
    const s = await kit(
      runJson([card("T-0201", { state: "running", step: "pre-checked" })], {
        status: "stopped",
        stopReason: "develop-hold",
        stopDetail: "develop diverged",
      }),
      eventLine(at(3), "run-stopped", undefined, { reason: "develop-hold" }),
    );
    expect(now(s).run).toMatchObject({
      status: "stopped",
      stopReason: "develop hold: develop diverged",
      lastEventAt: at(3),
    });
    expect(item(s, "T-0201")).toMatchObject({
      column: "blocked",
      run: { label: "Stopped: checked, waiting for review" },
    });
  });
});

describe("the watcher during a run", { timeout: 30_000 }, () => {
  it("tells a new event without a full read of the repo", async () => {
    const start = eventLine(at(1), "card-started", "T-0201");
    writeRun(fx.repo, {
      run: runJson([card("T-0201", { state: "running", step: "run" })]),
      events: start,
    });
    const seen: KitEvent[] = [];
    const watcher = watchRepo(fx.repo, (e) => seen.push(e), { intervalMs: 50 });
    await watcher.ready;
    const last = () => {
      const e = seen.at(-1);
      return e?.kind === "snapshot" ? e.snapshot : null;
    };
    const cards = last()?.cards;
    writeRun(fx.repo, {
      events:
        start +
        eventLine(at(2), "agent-started", "T-0201", { role: "reviewer" }),
    });
    await expect
      .poll(() => last()?.run?.cards[0]?.step, { timeout: 10_000 })
      .toBe("review");
    expect(FULL_READ_EVERY).toBeGreaterThan(2);
    expect(last()?.cards).toBe(cards);

    // Caught half-written, the last good read stays on show.
    const told = seen.length;
    writeRun(fx.repo, { run: '{"v":1,"runId":"run-1","car' });
    await new Promise((r) => setTimeout(r, 1000));
    expect(last()?.run?.cards[0]?.step).toBe("review");
    expect(seen).toHaveLength(told);
    await watcher.stop();
  });
});

describe(
  "run files that are missing, broken or old",
  { timeout: 30_000 },
  () => {
    it.each([
      ["missing", null],
      ["empty", ""],
      ["half-written", '{"v":1,"runId":"run-1","cards":[{"ca'],
      ["not an object", "[]"],
      ["another version", '{"v":9,"runId":"r","cards":[]}'],
      ["without cards", '{"v":1,"runId":"r"}'],
    ])("%s: no run, and the cards still show", async (_name, run) => {
      const s = await kit(run, "not json\n");
      expect(now(s).run).toBeNull();
      expect(item(s, "T-0201")?.column).toBe("ready");
    });

    it("reads what it can of an older run.json with no events file", async () => {
      const s = await kit(
        JSON.stringify({
          v: 1,
          runId: "old",
          cards: [
            { card: { cardId: "T-0201" }, status: "running" },
            { nonsense: true },
            {
              card: { cardId: "T-0202" },
              status: "done",
              outcome: { kind: "?" },
            },
          ],
        }),
        null,
      );
      expect(now(s).run).toMatchObject({
        status: "unknown",
        startedAt: null,
        lastEventAt: null,
        cards: [
          { id: "T-0201", title: "T-0201", step: "building" },
          { id: "T-0202", step: "done" },
        ],
      });
    });

    it("skips a half-written last event", async () => {
      const s = await kit(
        runJson([card("T-0201", { state: "running", step: "run" })]),
        `${eventLine(at(1), "card-started", "T-0201")}{"t":"2026-12-2`,
      );
      expect(now(s).run?.lastEventAt).toBe(at(1));
    });
  },
);
