// What the runner's current or last run asks of the owner: the cards it held,
// a builder's question, and the PRs it opened. A card held only because one it
// depends on is held asks nothing itself: the one it waits on says so.
import { RETRIED_ON_RESUME } from "@arynbht/rachetari-runner";

import type { KitSnapshot } from "../kit/watch";
import type { NeedsYouItem } from "../../shared/ipc";
import type { RunCard, RunView } from "../../shared/run";

/** The run's line for a card, or null when it isn't in the run. */
export const runCardOf = (snapshot: KitSnapshot, id: string): RunCard | null =>
  snapshot.run?.cards.find((c) => c.id === id) ?? null;

/** The cards that wait on `id`, directly or through another card. */
function behind(run: RunView, id: string): string[] {
  const found = new Set([id]);
  for (let size = 0; size !== found.size;) {
    size = found.size;
    for (const c of run.cards)
      if (c.dependsOn.some((d) => found.has(d))) found.add(c.id);
  }
  found.delete(id);
  return [...found].sort();
}

const REPORT = ".rachetari/run-report.md";

/** What settles a hold, by the runner's reason for it. */
function heldTodo(id: string, reason: string): string {
  const again = `run it again with \`rachetari run --cards ${id} --go\``;
  switch (reason) {
    case "builder-question":
      return `Answer it on Now, or after "Answer:" under ${id} in .rachetari/questions.md. It carries on when you run \`rachetari run --resume --go\`.`;
    case "out-of-scope":
      return `Add those files to "Files in scope" in the card if they belong to it, or give them a card of their own, then ${again}.`;
    case "stop-and-ask":
      return `Read that part of the diff on card/${id}. If the card should do it, finish it by hand; if not, change the card and ${again}.`;
    case "card-refused":
      return `Fix what it names in cards/${id}.md, or do the card in a session of your own, then ${again}.`;
    case "usage-limit":
      return "Once the usage limit resets, resume the run on Now, or with `rachetari run --resume --go`.";
    default:
      if (RETRIED_ON_RESUME.has(reason))
        return "Fix what it names, then resume the run on Now, or with `rachetari run --resume --go`. Nothing is built twice.";
      return `Read ${id} in ${REPORT}, fix the cause, then ${again}.`;
  }
}

function heldWhy(run: RunView, card: RunCard, reason: string, detail: string) {
  const waiting = behind(run, card.id);
  const said =
    reason === "builder-question"
      ? detail
      : [reason.replaceAll("-", " "), detail.split("\n")[0]]
          .filter(Boolean)
          .join(": ");
  return waiting.length === 0
    ? said
    : `${said} (${waiting.join(", ")} ${waiting.length === 1 ? "waits" : "wait"} on it)`;
}

/** The items the run adds to Needs you; none for a card that has landed since. */
export function runNeeds(snapshot: KitSnapshot): NeedsYouItem[] {
  const { run } = snapshot;
  if (!run) return [];
  const landed = new Set(snapshot.done.map((d) => d.id));
  return run.cards.flatMap((card): NeedsYouItem[] => {
    if (landed.has(card.id)) return [];
    const base = {
      id: card.id,
      title: card.title,
      branch:
        snapshot.cards.find((c) => c.card?.id === card.id)?.branch ??
        `card/${card.id}`,
      at: card.last?.at ?? run.startedAt,
    };
    if (card.step === "pr" && card.prUrl)
      return [
        {
          ...base,
          kind: "merge",
          why: "The runner opened a PR, which waits for you to merge it.",
          todo: `Review and merge ${card.prUrl}.`,
        },
      ];
    if (!card.held || card.held.reason === "parent-held") return [];
    const { reason, detail } = card.held;
    const answered = Boolean(card.answer);
    // The run reads answers when it's resumed, so until it ends there's nothing to do.
    if (answered && run.status === "running") return [];
    return [
      {
        ...base,
        kind: reason === "builder-question" ? "question" : "run-held",
        why: heldWhy(run, card, reason, detail),
        todo: answered
          ? "It has your answer. Resume the run on Now, or with `rachetari run --resume --go`."
          : heldTodo(card.id, reason),
        ...(answered && { answered }),
      },
    ];
  });
}
