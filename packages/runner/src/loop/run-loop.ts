import { runCard } from "../pipeline/run-card.js";
import type {
  CardRunInput,
  CardRunResult,
  Outcome,
  RunEvent,
} from "../pipeline/types.js";
import type { PreflightInput } from "../preflight/types.js";
import { runPreflight } from "../preflight/run.js";
import {
  cleanupMerged,
  discardCardWork,
  inspectCardBranch,
} from "./cleanup.js";
import { renderReport } from "./report.js";
import { repushDevelop, REPUSH_BRANCH, syncDevelop } from "./repush.js";
import type {
  CardState,
  LoopDeps,
  LoopInput,
  RunState,
  RunSummary,
  StopReason,
} from "./types.js";

const MINUTE = 60_000;

/** What resume did with a card left running: finished it, held the run, or restarts it. */
type Recovery = "finished" | "hold" | "restart";
/** Holds that say the machine or remote is the problem, not the card. */
const INFRA_HOLDS = new Set([
  "preflight",
  "worktree-failed",
  "develop-not-checked-out",
  "push-failed",
  "pr-failed",
]);
const MAX_INFRA_IN_A_ROW = 2;

const sumLines = (numstat: string): number =>
  numstat.split("\n").reduce(
    (n, l) =>
      n +
      l
        .split("\t")
        .slice(0, 2)
        .reduce((a, x) => a + (Number(x) || 0), 0),
    0,
  );

function announceOutcome(
  emit: (e: RunEvent) => void,
  cardId: string,
  o: Outcome,
): void {
  if (o.kind === "merged") emit({ type: "merged", cardId, sha: o.sha });
  else if (o.kind === "pr-opened")
    emit({ type: "pr-opened", cardId, url: o.url });
  else if (o.kind === "held") {
    emit({ type: "held", cardId, reason: o.reason, detail: o.detail });
    if (o.reason === "stop-and-ask")
      emit({ type: "question", cardId, detail: o.detail });
  } else if (o.reason === "usage-limit")
    emit({ type: "usage-warning", cardId, detail: o.detail });
  else emit({ type: "held", cardId, reason: o.reason, detail: o.detail });
}

function limitStop(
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

function preflightInput(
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
    },
    ...(input.validator ? { validator: input.validator } : {}),
    ...(input.machineJsonPath
      ? { machineJsonPath: input.machineJsonPath }
      : {}),
  };
}

const isInfra = (o: Outcome): boolean =>
  (o.kind === "held" && INFRA_HOLDS.has(o.reason)) ||
  (o.kind === "stopped" && o.reason === "timeout");

/**
 * The run loop (refit 4.3): approved cards, one at a time (one lane). Preflight runs
 * before each card. Stops cleanly on the review budget, the card cap, the time cap, a
 * usage limit (never retried), or two infrastructure holds in a row. State goes to disk
 * before and after each step (4.5), so `resume` can pick up after a crash.
 */
export async function runLoop(
  deps: LoopDeps,
  input: LoopInput,
  resumeState?: RunState,
): Promise<RunSummary> {
  const now = deps.pipeline.now;
  const base = input.base ?? "develop";
  const sessionStart = now();
  const statePath = input.statePath ?? `${input.repoPath}/.rachetari/run.json`;
  const reportPath =
    input.reportPath ?? `${input.repoPath}/.rachetari/run-report.md`;
  const state: RunState = resumeState ?? {
    v: 1,
    runId: input.runId ?? `run-${sessionStart}`,
    startedAt: sessionStart,
    status: "running",
    usage: { cards: 0, reviewableLines: 0 },
    cards: input.cards.map((card) => ({ card, status: "pending" })),
  };
  state.status = "running";
  delete state.stopReason;
  delete state.stopDetail;
  const announce = (cardId: string, o: Outcome): void =>
    announceOutcome(emit, cardId, o);
  const emit = (event: RunEvent): void => {
    try {
      deps.emit?.(event);
    } catch {
      // a listener must never break a run
    }
  };
  const pipeline = { ...deps.pipeline, emit };
  const save = (): Promise<void> =>
    deps.store.writeAtomic(statePath, `${JSON.stringify(state, null, 2)}\n`);
  const writeReport = (): Promise<void> =>
    deps.store.writeAtomic(reportPath, renderReport(state));
  const preflight =
    deps.preflightFn ??
    ((i: PreflightInput) => runPreflight(deps.preflight, i));
  const runCardFn: (
    d: typeof pipeline,
    i: CardRunInput,
  ) => Promise<CardRunResult> = deps.runCardFn ?? runCard;

  /** Merged card: report, then cleanup, each saved before the next. */
  const finishCard = async (cs: CardState): Promise<void> => {
    cs.step = "report";
    await save();
    await writeReport();
    if (cs.outcome?.kind === "merged") {
      cs.step = "cleanup";
      await save();
      const c = await cleanupMerged(
        deps.pipeline.git,
        { repoPath: input.repoPath, cardId: cs.card.cardId, base },
        deps.pipeline.fs,
      );
      cs.cleanup = c;
      emit({
        type: "cleanup",
        cardId: cs.card.cardId,
        status: c.status,
        detail: c.detail,
      });
    }
    cs.step = "done";
    cs.status = "done";
    await save();
    await writeReport();
  };

  /**
   * On resume, a merge made locally but never pushed is pushed (develop only, fast-forward
   * only, see repush.ts). A hold leaves the card at step `cleanup` and stops the run.
   */
  const repush = async (cs: CardState, sha: string): Promise<boolean> => {
    const r = await repushDevelop(deps.pipeline.git, {
      repoPath: input.repoPath,
      base,
      mergeSha: sha,
    });
    if (r.status === "pushed" || r.status === "already-pushed") return true;
    cs.step = "cleanup";
    cs.cleanup = { status: "paused", steps: [], detail: r.detail };
    emit({
      type: "cleanup",
      cardId: cs.card.cardId,
      status: "paused",
      detail: r.detail,
    });
    await save();
    await writeReport();
    return false;
  };

  /** On resume: a card left `running` is finished, or restarted from a fresh builder. */
  const recover = async (cs: CardState): Promise<Recovery> => {
    if (cs.step === "report" || cs.step === "cleanup") {
      if (cs.outcome?.kind === "merged" && !(await repush(cs, cs.outcome.sha)))
        return "hold";
      await finishCard(cs);
      return "finished";
    }
    const b = await inspectCardBranch(
      deps.pipeline.git,
      input.repoPath,
      cs.card.cardId,
      base,
    );
    if (b.state === "merged") {
      cs.outcome = { kind: "merged", sha: b.sha };
      if (!(await repush(cs, b.sha))) return "hold";
      state.usage.cards += 1;
      announce(cs.card.cardId, cs.outcome);
      await finishCard(cs);
      return "finished";
    }
    if (b.state === "unmerged")
      await discardCardWork(
        deps.pipeline.git,
        input.repoPath,
        cs.card.cardId,
        deps.pipeline.fs,
      );
    delete cs.outcome;
    cs.status = "pending";
    delete cs.step;
    await save();
    return "restart";
  };

  /** Preflight for one card: a stop, or a hold recorded on the card (`infra` says whose fault). */
  const preflightCard = async (
    cs: CardState,
  ): Promise<{ stop?: StopReason; infra?: boolean } | undefined> => {
    const pf = await preflight(preflightInput(input, state, cs));
    if (pf.ok) return undefined;
    const failed = pf.results.filter((r) => r.status === "fail");
    if (failed.some((r) => r.id === "review-budget"))
      return { stop: "review-budget" };
    cs.outcome = {
      kind: "held",
      reason: "preflight",
      detail: failed.map((r) => `${r.id}: ${r.reason}`).join("; "),
    };
    announce(cs.card.cardId, cs.outcome);
    cs.status = "done";
    cs.step = "report";
    await save();
    await writeReport();
    // A bad card is the card's problem; anything else failing is the machine's.
    return { infra: !failed.every((r) => r.id === "card") };
  };

  /** Runs one card through the pipeline and records it. */
  const execCard = async (
    cs: CardState,
  ): Promise<{ stop?: StopReason; infra: boolean }> => {
    const { cardId } = cs.card;
    cs.status = "running";
    cs.step = "run";
    await save();
    emit({ type: "card-started", cardId });
    const result = await runCardFn(pipeline, {
      repoPath: input.repoPath,
      cardId,
      cardPath: cs.card.cardPath,
      filesInScope: cs.card.filesInScope,
      gate: cs.card.gate,
      config: input.config,
      base,
      ...(input.platform ? { platform: input.platform } : {}),
    });
    cs.outcome = result.outcome;
    cs.costUsd = result.agents.reduce((n, a) => n + a.costUsd, 0);
    cs.fixRounds = result.fixRounds;
    announce(cardId, result.outcome);
    if (
      result.outcome.kind === "stopped" &&
      result.outcome.reason === "usage-limit"
    ) {
      // Left `running` at step `run`: a resume restarts it from a fresh builder.
      await save();
      await writeReport();
      return { stop: "usage-limit", infra: false };
    }
    const numstat = await deps.pipeline.git.run(
      ["diff", "--numstat", `${base}...card/${cardId}`],
      input.repoPath,
    );
    cs.lines = numstat.code === 0 ? sumLines(numstat.stdout) : 0;
    state.usage.cards += 1;
    state.usage.reviewableLines += cs.lines;
    await finishCard(cs);
    return { infra: isInfra(result.outcome) };
  };

  /**
   * Once per run, before the first card runs: origin/develop is fetched and a behind
   * local develop fast-forwarded; a divergence or a failed fetch stops the run.
   */
  let synced = false;
  const syncBase = async (): Promise<StopReason | undefined> => {
    if (synced || base !== REPUSH_BRANCH) return undefined;
    synced = true;
    const sync = await syncDevelop(deps.pipeline.git, {
      repoPath: input.repoPath,
      base,
      fastForward: true,
    });
    if (sync.status !== "diverged" && sync.status !== "fetch-failed")
      return undefined;
    state.stopDetail = sync.detail;
    return "develop-hold";
  };

  const beforeCard = async (rec: Recovery): Promise<StopReason | undefined> =>
    rec === "hold"
      ? "develop-hold"
      : (limitStop(input.limits, state, now() - sessionStart) ??
        (await syncBase()));
  await save();
  let stop: StopReason | undefined;
  let infraInARow = 0;
  for (const cs of state.cards) {
    if (cs.status === "done") continue;
    const rec: Recovery =
      cs.status === "running" ? await recover(cs) : "restart";
    if (rec === "finished") continue;
    stop = await beforeCard(rec);
    if (stop) break;
    const pf = await preflightCard(cs);
    const step = pf ?? (await execCard(cs));
    if (step.stop) {
      stop = step.stop;
      break;
    }
    infraInARow = step.infra ? infraInARow + 1 : 0;
    if (infraInARow >= MAX_INFRA_IN_A_ROW) {
      stop = "infra-holds";
      break;
    }
  }

  state.status = stop ? "stopped" : "complete";
  if (stop) state.stopReason = stop;
  await save();
  await writeReport();
  const reason: StopReason = stop ?? "complete";
  emit({ type: "run-stopped", reason });
  return {
    stopReason: reason,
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

/** Picks up a saved run at the first unfinished card and step. */
export function resume(
  deps: LoopDeps,
  input: LoopInput,
  state: RunState,
): Promise<RunSummary> {
  return runLoop(deps, input, state);
}
