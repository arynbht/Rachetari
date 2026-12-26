import { holdClass } from "../pipeline/hold-class.js";
import { opensPr } from "./repush.js";
import type { CardRunInput, Outcome, RunEvent } from "../pipeline/types.js";
import type { GitRunner, PreflightInput } from "../preflight/types.js";
import { orderByDependencies } from "./dependencies.js";
import type {
  CardState,
  LoopInput,
  RunState,
  RunSummary,
  StopReason,
} from "./types.js";

const MINUTE = 60_000;

export const sumLines = (numstat: string): number =>
  numstat.split("\n").reduce(
    (n, l) =>
      n +
      l
        .split("\t")
        .slice(0, 2)
        .reduce((a, x) => a + (Number(x) || 0), 0),
    0,
  );

export const delivered = (o: Outcome | undefined): boolean =>
  o?.kind === "merged" || o?.kind === "pr-opened";

/** Held for a reason of its own that another card could meet too, not for the owner. */
export const isFailure = (o: Outcome | undefined): boolean =>
  o !== undefined && ["infra", "check", "review"].includes(holdClass(o) ?? "");

export function announceOutcome(
  emit: (e: RunEvent) => void,
  cardId: string,
  o: Outcome,
): void {
  if (o.kind === "merged") emit({ type: "merged", cardId, sha: o.sha });
  else if (o.kind === "pr-opened")
    emit({ type: "pr-opened", cardId, url: o.url });
  else if (o.kind === "held") {
    emit({ type: "held", cardId, reason: o.reason, detail: o.detail });
    const c = holdClass(o);
    if (c === "question" || c === "scope")
      emit({ type: "question", cardId, detail: o.detail });
  } else if (o.reason === "usage-limit")
    emit({ type: "usage-warning", cardId, detail: o.detail });
  else emit({ type: "held", cardId, reason: o.reason, detail: o.detail });
}

export function limitStop(
  limits: LoopInput["limits"],
  state: RunState,
  elapsedMs: number,
): StopReason | undefined {
  const { maxCards, maxMinutes } = limits ?? {};
  if (maxCards !== undefined && state.usage.cards >= maxCards)
    return "card-cap";
  if (maxMinutes !== undefined && elapsedMs >= maxMinutes * MINUTE)
    return "time-cap";
  return undefined;
}

/** The size a card is planned at (`/plan`): what one that isn't done yet may still add. */
const PLANNED_LINES = 300;

/**
 * What waits for the owner to read: the pull requests this run opened, and the cards on
 * their way to one, at the planned size or the largest so far, so starting one more can't
 * pass the review budget. A card that merges by itself never adds to it, and never waits
 * for it.
 */
function toRead(
  input: LoopInput,
  base: string,
  state: RunState,
  cs: CardState,
): { cards: number; reviewableLines: number } {
  const byPr = (c: CardState) =>
    c.stackedOn !== undefined || opensPr(input.config, base, c.card.gate);
  if (!byPr(cs)) return { cards: 0, reviewableLines: 0 };
  const opened = state.cards.filter((c) => c.outcome?.kind === "pr-opened");
  const landing = state.cards.filter(
    (c) => c !== cs && c.status === "running" && !c.outcome && byPr(c),
  ).length;
  const sizes = opened.map((c) => c.lines ?? 0);
  return {
    cards: opened.length + landing,
    reviewableLines:
      sizes.reduce((a, b) => a + b, 0) +
      landing * Math.max(PLANNED_LINES, ...sizes),
  };
}

/** What a run that ended on a full review budget tells the owner. */
export function keptBack(state: RunState): string {
  const ids = state.cards
    .filter((c) => c.status === "pending")
    .map((c) => c.card.cardId);
  return `the open pull requests are as much as you read at once; merge them, then start a new run for ${ids.join(", ")}`;
}

/** `going` is how many cards run in the other lanes. */
export function preflightInput(
  input: LoopInput,
  base: string,
  state: RunState,
  cs: CardState,
  going: number,
): PreflightInput {
  return {
    repoPath: input.repoPath,
    rachetariJsonPath: input.rachetariJsonPath,
    cardText: cs.card.cardText,
    usage: {
      runningAgents: going,
      ...toRead(input, base, state, cs),
      ...(state.usage.agentRamGb !== undefined
        ? { agentRamGb: state.usage.agentRamGb }
        : {}),
    },
    ...(input.validator ? { validator: input.validator } : {}),
    ...(input.machineJsonPath
      ? { machineJsonPath: input.machineJsonPath }
      : {}),
  };
}

export function cardRunInput(
  input: LoopInput,
  base: string,
  cs: CardState,
): CardRunInput {
  return {
    repoPath: input.repoPath,
    cardId: cs.card.cardId,
    cardPath: cs.card.cardPath,
    filesInScope: cs.card.filesInScope,
    gate: cs.card.gate,
    ...(cs.costUsd ? { spentUsd: cs.costUsd } : {}),
    ...(cs.card.fast ? { fast: { cardText: cs.card.cardText } } : {}),
    ...(cs.answers ? { answers: cs.answers } : {}),
    config: input.config,
    base,
    ...(cs.stackedOn ? { stackedOn: cs.stackedOn } : {}),
    ...(input.config.deliver ? { deliver: input.config.deliver } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
  };
}

export function loopPaths(input: LoopInput) {
  const dir = `${input.repoPath}/.rachetari`;
  return {
    statePath: input.statePath ?? `${dir}/run.json`,
    reportPath: input.reportPath ?? `${dir}/run-report.md`,
    questionsPath: input.questionsPath ?? `${dir}/questions.md`,
  };
}

export function freshState(input: LoopInput, startedAt: number): RunState {
  return {
    v: 1,
    runId: input.runId ?? `run-${startedAt}`,
    startedAt,
    status: "running",
    usage: { cards: 0, reviewableLines: 0 },
    cards: orderByDependencies(input.cards).map((card) => ({
      card,
      status: "pending",
    })),
  };
}

export function summarize(state: RunState, stopReason: StopReason): RunSummary {
  return {
    stopReason,
    usage: state.usage,
    costUsd: state.cards.reduce((n, c) => n + (c.costUsd ?? 0), 0),
    cards: state.cards.map((c) => ({
      cardId: c.card.cardId,
      outcome: c.outcome ?? { kind: "not-run" },
      cleanup: c.cleanup,
    })),
    state,
  };
}

export const waitingForJudge = (state: RunState): CardState[] =>
  state.cards.filter((c) => c.status === "running" && c.step === "pre-checked");

export const waitsInRun = (state: RunState, cs: CardState): boolean =>
  (cs.card.dependsOn ?? []).some((d) =>
    state.cards.some((c) => c.card.cardId === d && c.status !== "done"),
  );

/**
 * A card's changed lines, without its own card file; after a merge, base...card is empty,
 * so the merge's own (F12).
 */
export async function cardLines(
  git: GitRunner,
  repoPath: string,
  base: string,
  cs: CardState,
): Promise<number> {
  const range =
    cs.outcome?.kind === "merged"
      ? [`${cs.outcome.sha}^1`, cs.outcome.sha]
      : [`${cs.stackedOn?.branch ?? base}...card/${cs.card.cardId}`];
  const numstat = await git.run(["diff", "--numstat", ...range], repoPath);
  if (numstat.code !== 0) return 0;
  const rows = numstat.stdout
    .split(/\r?\n/)
    .filter((row) => row.split("\t")[2] !== cs.card.cardPath);
  return sumLines(rows.join("\n"));
}
