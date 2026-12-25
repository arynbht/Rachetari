import { join } from "node:path";

import {
  type AnsweredRun,
  applyAnswers,
  parseRunState,
  retryOnResume,
  type RunState,
  type StateStore,
} from "@arynbht/rachetari-runner";

export interface SavedRun extends Pick<AnsweredRun, "answered" | "waiting"> {
  state: RunState | undefined;
  /** Cards a resume tries again: held before they started, or not delivered. */
  again: string[];
}

/** `.rachetari/run.json`; for a resume, with the answers in `questions.md` applied. */
export async function readSavedRun(
  store: StateStore,
  repo: string,
  resuming: boolean,
): Promise<SavedRun> {
  const read = (name: string) => store.readText(join(repo, ".rachetari", name));
  const state = parseRunState(await read("run.json"));
  if (!state || !resuming)
    return { state, answered: [], waiting: [], again: [] };
  const { state: retried, again } = retryOnResume(state);
  return { ...applyAnswers(retried, await read("questions.md")), again };
}

const WHERE = 'write it after "Answer:" in .rachetari/questions.md';

/** The cards left out, by reason: each one named, or how many when there are over three. */
export function skippedLines(
  skipped: Array<{ file: string; reason: string }>,
): string[] {
  const by = new Map<string, string[]>();
  for (const { file, reason } of skipped)
    by.set(reason, [...(by.get(reason) ?? []), file]);
  return [...by].flatMap(([reason, files]) =>
    files.length > 3
      ? [`${files.length} cards: ${reason}`]
      : files.map((f) => `${f}: ${reason}`),
  );
}

/** Why there is nothing to run: for a resume, or for the cards in `cards/`. */
export function nothingToRun(
  waiting: string[],
  skipped: Array<{ file: string; reason: string }> = [],
): string {
  if (waiting.length > 0)
    return `no cards to run; ${waiting.join(", ")} held, waiting for your answer: ${WHERE}`;
  return skipped.length === 0
    ? "no cards to run"
    : `no cards to run (${skippedLines(skipped).join("; ")})`;
}

/** The plan's lines on answered and unanswered questions; none when there are neither. */
export function answerLines(r: Omit<SavedRun, "state">): string[] {
  return [
    ...(r.answered.length
      ? [
          "answered, carrying on from their branches:",
          ...r.answered.map(
            (a) => `  ${a.cardId}: ${a.answer.replaceAll("\n", "\n    ")}`,
          ),
        ]
      : []),
    ...(r.again.length
      ? [`trying again what stopped them: ${r.again.join(", ")}`]
      : []),
    ...(r.waiting.length
      ? [
          "still held:",
          ...r.waiting.map(
            (id) => `  ${id}: waiting for your answer (${WHERE})`,
          ),
        ]
      : []),
  ];
}
