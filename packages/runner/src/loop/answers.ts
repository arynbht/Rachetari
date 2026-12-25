import { dependents, questionKind, renderQuestions } from "./report.js";
import type { CardState, RunState, StateStore } from "./types.js";

/**
 * The owner's answers in `questions.md`, by card id: whatever follows a section's
 * `Answer:`, on that line and below it, up to the next section. Only for cards still held
 * on the kind of question the section names, and only from this run's own file.
 */
export function readAnswers(
  text: string | undefined,
  state: RunState,
): Map<string, string> {
  const found = new Map<string, string>();
  const lines = (text ?? "").split(/\r?\n/);
  const run = /# Questions from run (.+?)\s*$/.exec(lines[0] ?? "")?.[1];
  if (run !== state.runId) return found;
  const cards = new Map(state.cards.map((c) => [c.card.cardId, c]));
  let id: string | undefined;
  let answer: string[] | undefined;
  const close = () => {
    const said = answer?.join("\n").trim();
    if (id && said) found.set(id, said);
    id = answer = undefined;
  };
  for (const line of lines) {
    // The separator is any one token: an editor that saves in another encoding breaks "·".
    const head = /^## (\S+) \S+ (\S+)\s*$/.exec(line);
    const c = cards.get(head?.[1] ?? "");
    if (c || line.trim() === "## Stashed for you") {
      close();
      if (c && questionKind(c.outcome) === head?.[2]) id = c.card.cardId;
    } else if (answer) answer.push(line);
    else {
      const first = /^Answer:(.*)$/i.exec(line)?.[1];
      if (id && first !== undefined) answer = [first];
    }
  }
  close();
  return found;
}

/** Writes `questions.md`, keeping what the owner wrote under a question still open. */
export async function writeQuestions(
  store: StateStore,
  path: string,
  state: RunState,
): Promise<void> {
  const kept = readAnswers(await store.readText(path), state);
  await store.writeAtomic(path, renderQuestions(state, kept));
}

/** Paths on the answer's own `Allow files:` line: files the owner adds to the card. */
function allowedFiles(answer: string): string[] {
  const list = /^\s*Allow files:(.*)$/im.exec(answer)?.[1] ?? "";
  return list
    .split(",")
    .map((f) => f.replaceAll("`", "").trim().replaceAll("\\", "/"))
    .filter(Boolean);
}

/** Holds from before any work on the card: trying again costs and loses nothing. */
const NOT_STARTED: ReadonlySet<string> = new Set([
  "preflight",
  "worktree-failed",
]);
/** Holds of a finished card that GitHub or the network turned away. */
const NOT_DELIVERED: ReadonlySet<string> = new Set([
  "push-failed",
  "pr-failed",
]);
/** Every hold a resume tries again by itself, once the owner has fixed the cause. */
export const RETRIED_ON_RESUME: ReadonlySet<string> = new Set([
  ...NOT_STARTED,
  ...NOT_DELIVERED,
]);

/**
 * The saved run with the cards a resume tries again, and the cards held only because of
 * them (trial F49): one that never started is pending again, and one that was built but
 * not delivered goes back to its review, so nothing is built twice.
 */
export function retryOnResume(saved: RunState): {
  state: RunState;
  again: string[];
} {
  const reasonOf = (c: CardState) =>
    c.outcome?.kind === "held" ? c.outcome.reason : undefined;
  const again = saved.cards
    .filter((c) => RETRIED_ON_RESUME.has(reasonOf(c) ?? ""))
    .map((c) => c.card.cardId);
  const under = new Set(again.flatMap((id) => dependents(saved, id)));
  const cards = saved.cards.map((c) =>
    again.includes(c.card.cardId) ||
    (under.has(c.card.cardId) && reasonOf(c) === "parent-held")
      ? NOT_DELIVERED.has(reasonOf(c) ?? "")
        ? {
            ...reopen(c),
            status: "running" as const,
            step: "pre-checked" as const,
          }
        : reopen(c)
      : c,
  );
  return { state: { ...saved, cards }, again };
}

export interface AnsweredRun {
  state: RunState;
  /** Cards that carry on, with the answer read for each. */
  answered: Array<{ cardId: string; answer: string }>;
  /** Cards still held on a builder's question with no answer. */
  waiting: string[];
}

/** Pending again, with one infrastructure retry of its own. */
function reopen(cs: CardState): CardState {
  const open: CardState = { ...cs, status: "pending" };
  delete open.step;
  delete open.outcome;
  delete open.cleanup;
  delete open.retries;
  return open;
}

/**
 * The saved run with every answered builder's question reopened: the card is pending
 * again and carries the question and the answer, and so are the cards held only because
 * it was. Every other hold stays as it is. Changes nothing on disk.
 */
export function applyAnswers(
  saved: RunState,
  questionsText: string | undefined,
): AnsweredRun {
  const answers = readAnswers(questionsText, saved);
  const answered: AnsweredRun["answered"] = [];
  const waiting: string[] = [];
  const freed = new Set<string>();
  const cards = saved.cards.map((cs) => {
    const { cardId } = cs.card;
    const o = cs.outcome;
    if (o?.kind !== "held" || o.reason !== "builder-question") return cs;
    const answer = answers.get(cardId);
    if (answer === undefined) {
      waiting.push(cardId);
      return cs;
    }
    answered.push({ cardId, answer });
    for (const d of dependents(saved, cardId)) freed.add(d);
    const open = reopen(cs);
    const filesInScope = [
      ...new Set([...cs.card.filesInScope, ...allowedFiles(answer)]),
    ];
    return {
      ...open,
      card: { ...cs.card, filesInScope },
      answers: [...(cs.answers ?? []), { question: o.detail, answer }],
    };
  });
  const isFreed = ({ card, outcome: o }: CardState) =>
    freed.has(card.cardId) && o?.kind === "held" && o.reason === "parent-held";
  return {
    state: { ...saved, cards: cards.map((c) => (isFreed(c) ? reopen(c) : c)) },
    answered,
    waiting,
  };
}
