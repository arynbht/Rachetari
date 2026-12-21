import { describe, expect, it } from "vitest";
import type { HeldReason } from "../pipeline/types.js";
import { renderQuestions } from "./report.js";
import type { CardState, RunState } from "./types.js";

const card = (
  cardId: string,
  reason?: HeldReason,
  dependsOn?: string[],
): CardState => ({
  card: {
    cardId,
    cardPath: `cards/${cardId}.md`,
    cardText: "",
    filesInScope: [],
    gate: "low",
    ...(dependsOn ? { dependsOn } : {}),
  },
  status: reason ? "done" : "pending",
  ...(reason ? { outcome: { kind: "held", reason, detail: "why" } } : {}),
});

const run = (cards: CardState[], stashes?: string[]): RunState => ({
  v: 1,
  runId: "r1",
  startedAt: 0,
  status: "complete",
  usage: { cards: 0, reviewableLines: 0 },
  cards,
  ...(stashes ? { stashes } : {}),
});

describe("renderQuestions", () => {
  it("opens with each waiting card and its kind, then the stash count", () => {
    const q = renderQuestions(
      run(
        [
          card("a", "out-of-scope"),
          card("b", "builder-question"),
          card("c", undefined, ["a"]),
        ],
        ["stash one"],
      ),
    );
    const lead = q.split("\n")[2];
    expect(lead).toMatch(
      /^Waiting on you: a \(scope\), b \(builder-question\); 1 stash kept\./,
    );
    expect(q).toContain("Unblocks: a, c");
  });

  it("says plainly when nothing waits", () => {
    const q = renderQuestions(run([card("a", "merge-conflict"), card("b")]));
    expect(q.split("\n")[2]).toBe("Nothing is waiting for you.");
  });

  it("recommends an answer for each kind of hold", () => {
    const q = renderQuestions(
      run([
        card("a", "out-of-scope"),
        card("b", "stop-and-ask"),
        card("c", "builder-question"),
        card("d", "card-refused"),
      ]),
    );
    expect(q.match(/^Recommended: /gm)).toHaveLength(4);
  });
});
