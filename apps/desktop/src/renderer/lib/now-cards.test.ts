import { describe, expect, it } from "vitest";

import type { NeedsYouItem, NowState, TaskItem } from "../../shared/ipc";
import type { RunCard, RunView } from "../../shared/run";
import {
  boardOf,
  canRun,
  headlineOf,
  plainTitle,
  sectionName,
  stepsReached,
} from "./now-cards";

const task = (id: string, over: Partial<TaskItem> = {}): TaskItem => ({
  key: `branch:card/${id}`,
  id,
  title: `feat: ${id.toLowerCase()}`,
  column: "ready",
  status: "ready",
  heldBy: null,
  branch: `card/${id}`,
  file: null,
  dependsOn: [],
  run: null,
  updated: null,
  pr: null,
  unreadable: false,
  source: "card",
  needs: [],
  ...over,
});
const need = (id: string, over: Partial<NeedsYouItem> = {}): NeedsYouItem => ({
  kind: "question",
  id,
  title: `feat: ${id}`,
  branch: `card/${id}`,
  why: "Which one?",
  todo: "Answer it.",
  at: null,
  ...over,
});
const now = (needsYou: NeedsYouItem[]) =>
  ({ needsYou, running: [] }) as unknown as NowState;
const ids = (cards: { id: string }[]) => cards.map((c) => c.id);

describe("Now's columns", () => {
  it("has each card once: one that waits on you is in no other column", () => {
    const board = boardOf(now([need("T-1")]), [
      task("T-1", { column: "progress" }),
      task("T-2", { column: "progress" }),
      task("T-3"),
      task("T-4", { column: "done" }),
    ]);
    expect(ids(board.need)).toEqual(["T-1"]);
    expect(ids(board.run)).toEqual(["T-2"]);
    expect(ids(board.next)).toEqual(["T-3"]);
    expect(ids(board.ok)).toEqual(["T-4"]);
  });

  it("gives two items on one card, or two of a kind, keys of their own", () => {
    const board = boardOf(
      now([need("T-1"), need("T-1", { kind: "merge" }), need("T-1")]),
      [task("T-1")],
    );
    expect(new Set(board.need.map((c) => c.key)).size).toBe(3);
  });

  it("says what a next card waits for, ready ones first and ideas last", () => {
    const board = boardOf(now([]), [
      task("Next up 1", { column: "next", source: "next-up" }),
      task("T-2", { column: "draft" }),
      task("T-3", {
        dependsOn: [
          { id: "T-1", done: true },
          { id: "T-2", done: false },
        ],
      }),
    ]);
    expect(board.next.map((c) => [c.id, c.note])).toEqual([
      ["T-3", "After T-2"],
      ["T-2", "Draft"],
      ["Next up 1", "Idea"],
    ]);
  });

  it("has the newest merged card first", () => {
    const at = (updated: string) => ({ column: "done" as const, updated });
    const board = boardOf(now([]), [
      task("T-1", at("2026-12-01T00:00:00Z")),
      task("T-2", at("2026-12-02T00:00:00Z")),
    ]);
    expect(ids(board.ok)).toEqual(["T-2", "T-1"]);
  });
});

describe("Now's words", () => {
  it("drops a commit prefix from a title and nothing else", () => {
    expect(plainTitle("feat(app)!: the export button")).toBe(
      "The export button",
    );
    expect(plainTitle("Pin Node (`repo.toolchain`)")).toBe(
      "Pin Node (repo.toolchain)",
    );
    expect(plainTitle("Settings: one section at a time")).toBe(
      "Settings: one section at a time",
    );
  });

  it("puts the question in the headline and what explains it below", () => {
    expect(
      headlineOf("The old check opens three. Can I update it? It is one file."),
    ).toEqual({
      headline: "Can I update it?",
      rest: "The old check opens three. It is one file.",
    });
    expect(headlineOf("Round half up or half even?")).toEqual({
      headline: "Round half up or half even?",
      rest: "",
    });
    expect(headlineOf("Tell me about v1.2 first")).toEqual({
      headline: "Tell me about v1.2 first",
      rest: "",
    });
  });

  it("counts a running card's steps, and names the checklist's areas", () => {
    const at = (step: RunCard["step"]) => stepsReached({ step } as RunCard);
    expect([at("building"), at("review"), at("held")]).toEqual([1, 3, null]);
    expect(["cicd", "ux", "security"].map(sectionName)).toEqual([
      "CI/CD",
      "UX",
      "Security",
    ]);
  });
});

describe("what a run could do next", () => {
  const card = (over: Partial<RunCard>) =>
    ({ step: "done", held: null, ...over }) as RunCard;
  const run = (status: string, ...cards: RunCard[]) =>
    ({ status, cards }) as RunView;
  const planned = {
    column: "ready",
    file: "cards/T-0001.md",
    branch: null,
  } as TaskItem;

  it("does nothing while one is going, and starts approved cards after", () => {
    expect(canRun(run("running", card({ step: "stopped" })), [planned])).toBe(
      null,
    );
    expect(canRun(null, [planned])).toBe("start");
    expect(canRun(run("complete", card({})), [planned])).toBe("start");
    expect(canRun(null, [{ ...planned, branch: "card/T-0001" }])).toBe(null);
    expect(canRun(null, [{ ...planned, column: "draft" }])).toBe(null);
  });

  it("carries a run on before it starts another, so no answer is lost", () => {
    const held = (reason: string) => ({
      step: "held" as const,
      held: { reason, detail: "" },
    });
    for (const left of [
      card({ step: "stopped" }),
      card({ step: "waiting" }),
      card({
        step: "held",
        held: { reason: "push-failed", detail: "", resumes: true },
      }),
      card({ ...held("builder-question"), answer: "Yes." }),
    ])
      expect(canRun(run("stopped", left), [planned])).toBe("resume");
    const landed = { ...planned, id: "T-0009", column: "done" } as TaskItem;
    const stopped = card({ id: "T-0009", step: "stopped" });
    expect(canRun(run("stopped", stopped), [landed])).toBe(null);
    // A question with no answer yet has nothing to carry on.
    expect(
      canRun(run("complete", card(held("builder-question"))), [planned]),
    ).toBe("start");
  });
});
