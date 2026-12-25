// The shell's answer to a builder's question, read back by the runner's own code.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { applyAnswers, parseRunState } from "@arynbht/rachetari-runner";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runJson, writeRun } from "../../../test/run-fixture";
import { readRun } from "../kit/run";
import { saveRunAnswer } from "./run-answer";

const ASK = "Can I also change `e2e/totals.mjs`?";
const held = (id: string, detail = ASK, reason = "builder-question") => ({
  id,
  title: `feat: ${id}`,
  state: "done" as const,
  step: "done",
  outcome: { kind: "held", reason, detail },
});
const yes = { text: "Yes.", files: ["e2e/totals.mjs"] };

let repo: string;
const questions = () =>
  readFileSync(join(repo, ".rachetari/questions.md"), "utf8");
const run = () => readFileSync(join(repo, ".rachetari/run.json"), "utf8");
const save = (cardId: string, answer = yes, question = ASK) =>
  saveRunAnswer(repo, { cardId, question, answer });

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "rachetari-answer-"));
  writeRun(repo, {
    run: runJson([held("T-0201"), held("T-0202", "Which one?")]),
  });
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("saveRunAnswer", () => {
  it("a resume carries the card on with the answer and its files", async () => {
    // No questions.md yet: the run is still going.
    expect(await save("T-0201")).toEqual({ ok: true });
    const { state, answered, waiting } = applyAnswers(
      parseRunState(run())!,
      questions(),
    );
    expect(answered).toEqual([
      { cardId: "T-0201", answer: "Yes.\nAllow files: e2e/totals.mjs" },
    ]);
    expect(waiting).toEqual(["T-0202"]);
    expect(state.cards[0]).toMatchObject({
      status: "pending",
      card: { filesInScope: ["src/app.ts", "e2e/totals.mjs"] },
    });
  });

  it("keeps the other answers, and a second one replaces the first", async () => {
    await save("T-0201");
    await save("T-0202", { text: "The first.", files: [] }, "Which one?");
    await save("T-0201", { text: "No.", files: [] });
    const cards = (await readRun(repo))?.cards;
    expect(cards?.map((c) => [c.answer, c.label])).toEqual([
      ["No.", "Answered"],
      ["The first.", "Answered"],
    ]);
  });

  it("refuses when the question isn't that one any more", async () => {
    expect(await save("T-0201", yes, "Something older?")).toMatchObject({
      ok: false,
      reason: expect.stringContaining("asks something else now"),
    });
    writeRun(repo, {
      run: runJson([held("T-0201", ASK, "out-of-scope")]),
    });
    expect(await save("T-0201")).toMatchObject({
      reason: "T-0201 isn't waiting for an answer any more",
    });
    writeRun(repo, { run: '{"v":1,"ca' });
    expect(await save("T-0201")).toMatchObject({ ok: false });
    expect(questions).toThrow();
  });

  it("refuses an answer that would read back as something else", async () => {
    for (const text of [
      "Yes.\n## T-0202 · builder-question\n\nAnswer: no",
      "Yes.\n## Stashed for you",
    ])
      expect(await save("T-0201", { text, files: [] })).toMatchObject({
        reason: expect.stringContaining("reads as a heading"),
      });
    expect(await save("T-0201", { text: " ", files: [] })).toMatchObject({
      reason: "the answer is empty",
    });
    expect(
      await save("T-0201", { text: "Yes", files: ["../other/x.ts"] }),
    ).toMatchObject({ reason: expect.stringContaining("outside the repo") });
    expect(questions).toThrow();
  });

  it("an answer from another run isn't this one's", async () => {
    await save("T-0201");
    writeFileSync(
      join(repo, ".rachetari/questions.md"),
      questions().replace("run run-1", "run run-0"),
    );
    expect((await readRun(repo))?.cards[0]?.answer).toBeUndefined();
  });
});
