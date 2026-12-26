import { HOLD_CLASSES, holdClass } from "../pipeline/hold-class.js";
import type { HoldClass, Outcome } from "../pipeline/types.js";
import type { CardState, RunState } from "./types.js";

const describe = (o: Outcome | undefined): string => {
  if (!o) return "not run";
  switch (o.kind) {
    case "merged":
      return `merged (${o.sha.slice(0, 8)})`;
    case "pr-opened":
      return `PR opened: ${o.url}`;
    case "held":
      return `HELD [${holdClass(o)}] (${o.reason}): ${o.detail}`;
    case "stopped":
      return `STOPPED (${o.reason}): ${o.detail}`;
  }
};

function section(c: CardState): string {
  const lines = [`## ${c.card.cardId}`, `- Outcome: ${describe(c.outcome)}`];
  if (c.skills) lines.push(`- Skills: ${c.skills.join(", ") || "none named"}`);
  if (c.fixRounds !== undefined)
    lines.push(
      `- Fix rounds: ${c.fixRounds}${c.fixRoundKinds?.length ? ` (${c.fixRoundKinds.join(", ")})` : ""}`,
    );
  if (c.costUsd !== undefined) lines.push(`- Cost: $${c.costUsd.toFixed(2)}`);
  if (c.lines !== undefined) lines.push(`- Lines changed: ${c.lines}`);
  if (c.recovered?.length)
    lines.push(`- Infra recovery: ${c.recovered.join("; ")}`);
  if (c.leftovers?.length)
    lines.push(
      `- Left running, stopped: ${c.leftovers.map((l) => `${l.pid}${l.ports.length ? ` (port ${l.ports.join(", ")})` : ""}`).join(", ")}${
        c.sweep && (c.sweep.stillRunning.length || c.sweep.busyPorts.length)
          ? `; still running: ${c.sweep.stillRunning.join(", ") || "none"}, ports busy: ${c.sweep.busyPorts.join(", ") || "none"}`
          : ""
      }`,
    );
  if (c.notes?.length)
    lines.push("- Notes (not blocking):", ...c.notes.map((n) => `  - ${n}`));
  if (c.cleanup)
    lines.push(`- Cleanup: ${c.cleanup.status} - ${c.cleanup.detail}`);
  return lines.join("\n");
}

/** Held cards per class, every class listed so a zero is visible. */
export function classCounts(state: RunState): Record<HoldClass, number> {
  const counts = Object.fromEntries(HOLD_CLASSES.map((k) => [k, 0])) as Record<
    HoldClass,
    number
  >;
  for (const c of state.cards) {
    const k = c.outcome && holdClass(c.outcome);
    if (k) counts[k] += 1;
  }
  return counts;
}

/** The whole run report, rebuilt from the state so a restart never loses a section. */
export function renderReport(state: RunState, questionsPath?: string): string {
  const counts = classCounts(state);
  const notes = state.cards.reduce((n, c) => n + (c.notes?.length ?? 0), 0);
  const recovered = state.cards.filter((c) => c.recovered?.length).length;
  const head = [
    `# Run ${state.runId}`,
    `Status: ${state.status}${state.stopReason ? ` (${state.stopReason})` : ""}${state.stopDetail ? `: ${state.stopDetail}` : ""}`,
    `Cards delivered: ${state.usage.cards}; lines changed: ${state.usage.reviewableLines}`,
    `Holds by class: ${HOLD_CLASSES.map((k) => `${k} ${counts[k]}`).join(" · ")}`,
    `Infra recoveries: ${recovered}; notes (not blocking): ${notes}`,
    ...(questionsPath ? [`Questions: ${questionsPath}`] : []),
  ].join("\n");
  const body = state.cards
    .filter((c) => c.outcome !== undefined || c.status !== "pending")
    .map(section);
  return `${[head, ...body].join("\n\n")}\n`;
}

/** The cards that wait on `id`, directly or through another card. */
export function dependents(state: RunState, id: string): string[] {
  const out: string[] = [];
  const want = new Set([id]);
  for (const c of state.cards)
    if (c.card.dependsOn?.some((d) => want.has(d))) {
      want.add(c.card.cardId);
      out.push(c.card.cardId);
    }
  return out;
}

const RECOMMENDED: Record<string, string> = {
  scope:
    "Yes if the files belong to this change: add them to the card's Files in scope. Otherwise no, and give them a card of their own.",
  "stop-and-ask":
    "Read that part of the diff first. Approve only what the card asked for.",
  "builder-question":
    "Fill in the Answer line below, then run `rachetari run --resume` for the plan, and add `--go` to start. The card carries on from its branch. If your answer lets it change more files, name them on a line of their own under the answer: `Allow files: src/a.ts, src/b.ts`.",
  "card-refused":
    "Keep the risk path for a manual session, unless you approve it for this card by name.",
};

/** Waiting on you: the card ids with their kind, then the stash count. */
function waitingLine(kinds: string[], stashes: number): string {
  const parts = [
    ...(kinds.length ? [kinds.join(", ")] : []),
    ...(stashes ? [`${stashes} stash${stashes === 1 ? "" : "es"} kept`] : []),
  ];
  return parts.length
    ? `Waiting on you: ${parts.join("; ")}.`
    : "Nothing is waiting for you.";
}

/** The kind of question a held card waits on, as its section names it. */
export function questionKind(o: Outcome | undefined): string | undefined {
  if (o?.kind !== "held") return undefined;
  const k = holdClass(o);
  if (k === "scope") return "scope";
  return k === "question" ? o.reason : undefined;
}

/**
 * The one list the owner reads on return. It opens with what waits on them, then each
 * card held on a question (or a file outside its scope): what is asked, the recommended
 * answer, and what an answer unblocks. `answers` are what the owner wrote already, by card.
 */
export function renderQuestions(
  state: RunState,
  answers?: ReadonlyMap<string, string>,
): string {
  const kinds: string[] = [];
  const entries = state.cards.flatMap((c) => {
    const o = c.outcome;
    const kind = questionKind(o);
    if (o?.kind !== "held" || !kind) return [];
    kinds.push(`${c.card.cardId} (${kind})`);
    const waiting = dependents(state, c.card.cardId);
    const recommended = RECOMMENDED[kind];
    const answer = answers?.get(c.card.cardId);
    return [
      [
        `## ${c.card.cardId} · ${kind}`,
        "",
        kind === "scope"
          ? `Question: may this card change these files? ${o.detail}`
          : `Question: ${o.detail}`,
        "",
        ...(recommended ? [`Recommended: ${recommended}`, ""] : []),
        `Unblocks: ${[c.card.cardId, ...waiting].join(", ")}`,
        "",
        answer ? `Answer: ${answer}` : "Answer:",
      ].join("\n"),
    ];
  });
  const lead = waitingLine(kinds, state.stashes?.length ?? 0);
  const head = `# Questions from run ${state.runId}\n\n${lead}${
    entries.length === 0
      ? ""
      : ` Answer under each. \`rachetari run --resume\` reads the answers to a builder-question and runs the cards it unblocks; settle the other kinds in the card or its branch.`
  }`;
  // Owner decision 2026-12-21 (PR #128, Q1): a stash of the main checkout is kept, and
  // listed here so it is seen on return.
  const stashes = state.stashes?.length
    ? [
        [
          "## Stashed for you",
          "",
          "The main checkout had uncommitted changes, so the runner stashed them before retrying. Nothing is lost; `git stash list` shows them, `git stash pop` restores the latest.",
          "",
          ...state.stashes.map((m) => `- \`${m}\``),
        ].join("\n"),
      ]
    : [];
  return `${[head, ...entries, ...stashes].join("\n\n")}\n`;
}
