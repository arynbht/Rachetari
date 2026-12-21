import { holdClass } from "../pipeline/hold-class.js";
import type { Outcome, RunEvent } from "../pipeline/types.js";
import type { PreflightInput } from "../preflight/types.js";
import { orderByDependencies } from "./dependencies.js";
import type {
  CardState,
  LoopInput,
  RunState,
  RunSummary,
  StopReason,
} from "./types.js";

// The run loop's pure helpers, kept apart so run-loop.ts holds only the loop itself.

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

export function preflightInput(
  input: LoopInput,
  state: RunState,
  cs: CardState,
): PreflightInput {
  return {
    repoPath: input.repoPath,
    rachetariJsonPath: input.rachetariJsonPath,
    cardText: cs.card.cardText,
    usage: {
      runningAgents: 0,
      reviewableLines: state.usage.reviewableLines,
      cards: state.usage.cards,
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

/** Where the loop writes, with the defaults under `<repo>/.rachetari/`. */
export function loopPaths(input: LoopInput) {
  const dir = `${input.repoPath}/.rachetari`;
  return {
    statePath: input.statePath ?? `${dir}/run.json`,
    reportPath: input.reportPath ?? `${dir}/run-report.md`,
    questionsPath: input.questionsPath ?? `${dir}/questions.md`,
  };
}

/** A fresh run's state: every card pending, each after the cards it depends on. */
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

/** What `runLoop` returns: the stop, the usage, the cost and each card's outcome. */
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

/** Pre-checked cards waiting for the judge (refit 4.18); they count toward the card cap. */
export const waitingForJudge = (state: RunState): CardState[] =>
  state.cards.filter((c) => c.status === "running" && c.step === "pre-checked");

/** A card whose dependency in this run has not finished yet: it waits for a later wave. */
export const waitsInRun = (state: RunState, cs: CardState): boolean =>
  (cs.card.dependsOn ?? []).some((d) =>
    state.cards.some((c) => c.card.cardId === d && c.status !== "done"),
  );
