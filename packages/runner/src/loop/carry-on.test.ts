import { describe, expect, it } from "vitest";

import type { Outcome } from "../pipeline/types.js";
import type { PreflightInput } from "../preflight/types.js";
import {
  ends,
  laneCard as card,
  laneInput as input,
  laneWorld,
} from "./lane-fakes.js";
import { resume, runLoop } from "./run-loop.js";
import { parseRunState } from "./store.js";
import type { LoopInput } from "./types.js";

const pr: Outcome = { kind: "pr-opened", url: "u" };
const held = (reason: string): Outcome => ({
  kind: "held",
  reason: reason as never,
  detail: "d",
});
const forOwner = (id: string, over = {}) =>
  card(id, { gate: "needs-you", ...over });
const go = (w: ReturnType<typeof laneWorld>, i: LoopInput) =>
  w.clock.run(runLoop(w.deps, i));

/** Preflight with room for this many cards to read. */
const roomFor =
  (cards: number) =>
  ({ usage }: PreflightInput) =>
    usage.cards < cards
      ? { ok: true, results: [] }
      : {
          ok: false,
          results: [
            {
              id: "review-budget",
              status: "fail" as const,
              reason: "card budget used",
              spent: true as const,
            },
          ],
        };

const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);

describe("a plan longer than the review budget", () => {
  it("carries on through every card that merges by itself", async () => {
    const w = laneWorld({ preflight: roomFor(2) });
    const cards = ids(12).map((i) => card(i));
    const sum = await go(w, input(cards));
    expect(sum.stopReason).toBe("complete");
    expect(ends(sum)).toEqual(ids(12).map(() => "merged"));
  });

  it("keeps back only the cards the owner would have to read, and what needs them", async () => {
    const w = laneWorld({
      preflight: roomFor(1),
      outcomes: { a: pr },
    });
    const cards = [
      forOwner("a"),
      forOwner("b"),
      card("after-b", { dependsOn: ["b"] }),
      card("c"),
      card("d"),
    ];
    const sum = await go(w, input(cards));
    expect(sum.stopReason).toBe("review-budget");
    expect(ends(sum)).toEqual([
      "pr-opened",
      "not-run",
      "not-run",
      "merged",
      "merged",
    ]);
    expect(sum.state.stopDetail).toMatch(/start a new run for b, after-b$/);
    expect(w.events.some((e) => e.type === "held")).toBe(false);
  });

  it("takes a card it kept back once another ends without a pull request", async () => {
    const w = laneWorld({
      preflight: roomFor(1),
      outcomes: { a: held("builder-question"), b: pr },
    });
    const sum = await go(w, input([forOwner("a"), forOwner("b"), card("c")]));
    expect(ends(sum)).toEqual(["builder-question", "pr-opened", "merged"]);
    expect(sum.stopReason).toBe("complete");
  });

  it("counts every card when each one opens a pull request", async () => {
    const w = laneWorld({
      preflight: roomFor(2),
      outcomes: { c0: pr, c1: pr, c2: pr, c3: pr },
    });
    const cards = ids(4).map((i) => card(i));
    const config = {
      riskPaths: {},
      review: "per-card" as const,
      deliver: "pr" as const,
    };
    const sum = await go(w, input(cards, { config }));
    expect(sum.stopReason).toBe("review-budget");
    expect(w.order()).toEqual(["c0", "c1"]);
  });
});

describe("cards failing one after another", () => {
  const bad = held("checks-failed-twice");
  const cards = ids(9).map((i) => card(i));

  it("end the run after three, and a resume goes on with the rest", async () => {
    const w = laneWorld({ outcomes: { c1: bad, c2: bad, c3: bad } });
    const first = await go(w, input(cards, { lanes: 1 }));
    expect(first.stopReason).toBe("failing");
    expect(first.state.stopDetail).toContain("3 cards in a row failed");
    expect(w.order()).toEqual(["c0", "c1", "c2", "c3"]);

    const saved = parseRunState(w.files.get("/r/app/.rachetari/run.json")!)!;
    const rest = await w.clock.run(resume(w.deps, input([]), saved));
    expect(rest.stopReason).toBe("complete");
    expect(ends(rest).slice(4)).toEqual(ids(5).map(() => "merged"));
  });

  it("are counted afresh after one that is delivered, and questions never count", async () => {
    const ask = held("builder-question");
    const w = laneWorld({
      outcomes: { c0: bad, c1: bad, c3: bad, c4: bad, c5: ask, c6: ask },
    });
    const sum = await go(w, input(cards, { lanes: 1 }));
    expect(sum.stopReason).toBe("complete");
    expect(w.order()).toHaveLength(9);
  });
});
