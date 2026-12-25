import { join } from "node:path";

import {
  type AnsweredRun,
  applyAnswers,
  parseRunState,
  type RunState,
  type StateStore,
} from "@arynbht/rachetari-runner";

export interface SavedRun extends Pick<AnsweredRun, "answered" | "waiting"> {
  state: RunState | undefined;
}

/** `.rachetari/run.json`; for a resume, with the answers in `questions.md` applied. */
export async function readSavedRun(
  store: StateStore,
  repo: string,
  resuming: boolean,
): Promise<SavedRun> {
  const read = (name: string) => store.readText(join(repo, ".rachetari", name));
  const state = parseRunState(await read("run.json"));
  return state && resuming
    ? applyAnswers(state, await read("questions.md"))
    : { state, answered: [], waiting: [] };
}

const WHERE = 'write it after "Answer:" in .rachetari/questions.md';

/** Why a resume has nothing to run. */
export function nothingToRun(waiting: string[]): string {
  return waiting.length === 0
    ? "no cards to run"
    : `no cards to run; ${waiting.join(", ")} held, waiting for your answer: ${WHERE}`;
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
