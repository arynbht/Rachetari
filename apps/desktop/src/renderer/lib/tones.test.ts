import { describe, expect, it } from "vitest";

import type { ChecklistView, HomeRepo, TaskItem } from "../../shared/ipc";
import { cardsSay, healthSays, homeSays, itemTone, repoTone } from "./tones";

const item = (over: Partial<TaskItem>) =>
  ({ column: "ready", needs: [], ...over }) as TaskItem;
const NEED = [
  { kind: "question", label: "", todo: "" },
] as unknown as TaskItem["needs"];
const checklist = (...statuses: string[]) =>
  ({
    groups: [{ lines: statuses.map((status) => ({ status })) }],
  }) as unknown as ChecklistView;
const repo = (needs: number, running: number, cards = 1, ready = true) =>
  ({
    now: {
      ready,
      needsYou: Array(needs).fill({}),
      running: Array(running).fill({}),
      cards: Array(cards).fill({}),
      health: { hasBacklog: cards > 0 },
    },
  }) as unknown as HomeRepo;

describe("what a screen opens on", () => {
  it("gives a card the colour of what it needs before where it stands", () => {
    expect(itemTone(item({ column: "progress", needs: NEED }))).toBe("need");
    expect(
      (["next", "draft", "blocked", "progress", "pr", "done"] as const).map(
        (column) => itemTone(item({ column })),
      ),
    ).toEqual(["next", "next", "next", "run", "run", "ok"]);
  });

  it("says what the cards need, else what runs, else that nothing waits", () => {
    const run = item({ column: "progress" });
    expect(cardsSay([item({ needs: NEED }), run])).toEqual({
      tone: "need",
      headline: "1 card needs you.",
    });
    expect(cardsSay([run, run]).headline).toBe("2 cards are running.");
    expect(cardsSay([item({ column: "done" })])).toEqual({
      tone: "ok",
      headline: "Nothing needs you.",
    });
    expect([cardsSay([]).tone, cardsSay(null).tone]).toEqual(["next", "next"]);
  });

  it("is only green on Health when every check passes", () => {
    const said = (...s: string[]) => healthSays(checklist(...s));
    expect(said("fail", "unchecked", "pass").headline).toBe(
      "1 check fails and 1 is unchecked.",
    );
    expect(said("fail", "fail").headline).toBe("2 checks fail.");
    expect(said("unchecked", "pass")).toEqual({
      tone: "need",
      headline: "1 check is still unchecked.",
    });
    expect(said("pass", "n/a").tone).toBe("ok");
    expect(said().tone).toBe("next");
  });

  it("sums the repos, and never calls an unread one fine", () => {
    expect(homeSays([repo(2, 0), repo(1, 1)], 2).headline).toBe(
      "3 things need you.",
    );
    expect(homeSays([repo(0, 1), repo(0, 0)], 2).tone).toBe("run");
    expect(homeSays([repo(0, 0)], 1).tone).toBe("ok");
    expect(homeSays([], 0).headline).toBe("No repos yet.");
    expect(repoTone(repo(0, 0, 1, false))).toBe("next");
    const unread = repo(0, 0, 0, false);
    unread.now.error = "not a git repository";
    expect(homeSays([repo(0, 1), unread], 2)).toEqual({
      tone: "need",
      headline: "1 repo can't be read.",
    });
  });
});
