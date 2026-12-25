// Answering a builder's question from the shell: the answer goes into
// .rachetari/questions.md under its card, where `rachetari run --resume` reads it.
// The runner's own code reads and writes that file here too, so the two can't
// drift. It's a local file, kept out of git; nothing is committed or started.
import { join } from "node:path";

import {
  createFileStore,
  parseRunState,
  readAnswers,
  renderQuestions,
} from "@arynbht/rachetari-runner";

import {
  IpcChannel,
  type RunAnswerRequest,
  RunAnswerRequest as Request,
  RunAnswerResult,
} from "../../shared/ipc";
import { fileProblem, writeRunAnswer } from "../../shared/run-answer";

const no = (reason: string): RunAnswerResult => ({ ok: false, reason });

export async function saveRunAnswer(
  repo: string,
  { cardId, question, answer }: Omit<RunAnswerRequest, "repoPath">,
): Promise<RunAnswerResult> {
  const bad = answer.files.map(fileProblem).find(Boolean);
  if (bad) return no(bad);
  const store = createFileStore();
  const path = join(repo, ".rachetari", "questions.md");
  const state = parseRunState(
    await store.readText(join(repo, ".rachetari", "run.json")),
  );
  if (!state) return no("the run's file can't be read just now, try again");
  const held = state.cards.find((c) => c.card.cardId === cardId)?.outcome;
  if (held?.kind !== "held" || held.reason !== "builder-question")
    return no(`${cardId} isn't waiting for an answer any more`);
  if (held.detail !== question)
    return no("the builder asks something else now, so read it again first");

  const answers = readAnswers(await store.readText(path), state);
  const said = writeRunAnswer(answer);
  if (!answer.text.trim()) return no("the answer is empty");
  answers.set(cardId, said);
  const text = renderQuestions(state, answers);
  // An answer with a heading of the file's own in it would be read back cut short,
  // or as another card's.
  const back = readAnswers(text, state);
  if ([...answers].some(([id, a]) => back.get(id) !== a))
    return no('the answer has a line the runner reads as a heading ("## ...")');
  await store.writeAtomic(path, text);
  return { ok: true };
}

export function registerRunAnswer(
  ipc: {
    handle(channel: string, fn: (e: unknown, raw: unknown) => unknown): void;
  },
  registered: (asked: string) => Promise<string>,
): void {
  ipc.handle(IpcChannel.RunAnswer, async (_e, raw) => {
    const { repoPath, ...rest } = Request.parse(raw);
    return RunAnswerResult.parse(
      await saveRunAnswer(await registered(repoPath), rest),
    );
  });
}
