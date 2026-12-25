import { holdClass } from "../pipeline/hold-class.js";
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
 * `going` is how many cards run in the other lanes. Where each card goes on to its
 * delivery (`review: "per-card"`) they count as delivered already, at the planned size or
 * the largest so far, so starting one more can't pass a review budget one lane would keep.
 */
export function preflightInput(
  input: LoopInput,
  state: RunState,
  cs: CardState,
  going: number,
): PreflightInput {
  const landing = input.config.review === "per-card" ? going : 0;
  const each = Math.max(
    PLANNED_LINES,
    ...state.cards.filter((c) => delivered(c.outcome)).map((c) => c.lines ?? 0),
  );
  return {
    repoPath: input.repoPath,
    rachetariJsonPath: input.rachetariJsonPath,
    cardText: cs.card.cardText,
    usage: {
      runningAgents: going,
      reviewableLines: state.usage.reviewableLines + landing * each,
      cards: state.usage.cards + landing,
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
      : [`${base}...card/${cs.card.cardId}`];
  const numstat = await git.run(["diff", "--numstat", ...range], repoPath);
  if (numstat.code !== 0) return 0;
  const rows = numstat.stdout
    .split(/\r?\n/)
    .filter((row) => row.split("\t")[2] !== cs.card.cardPath);
  return sumLines(rows.join("\n"));
}
