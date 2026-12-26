import { emitSafely } from "../pipeline/emit.js";
import {
  attachCard,
  buildCard,
  runCard,
  type BuildResult,
  type CardSession,
} from "../pipeline/run-card.js";
import { mergeLow } from "../pipeline/merge-low.js";
import type {
  CardRunInput,
  CardRunResult,
  Outcome,
  PipelineDeps,
  RunEvent,
} from "../pipeline/types.js";
import { createTurn, createTurns } from "../pipeline/turns.js";
import type { PreflightInput } from "../preflight/types.js";
import { runPreflight } from "../preflight/run.js";
import { writeQuestions } from "./answers.js";
import {
  cleanupMerged,
  discardCardWork,
  inspectCardBranch,
  keepLeftBranchOf,
} from "./cleanup.js";
import { dependencyProblem, stackOn } from "./dependencies.js";
import {
  announceOutcome,
  cardRunInput,
  delivered,
  freshState,
  isFailure,
  keptBack,
  limitStop,
  loopPaths,
  preflightInput,
  cardLines,
  summarize,
  waitingForJudge,
} from "./loop-helpers.js";
import { MAX_LANES } from "./lanes.js";
import { createRecords } from "./records.js";
import { createMachineCare } from "./recovery.js";
import { renderReport } from "./report.js";
import { retryInfra, type RetryContext } from "./retry.js";
import {
  mayRepush,
  repushDevelop,
  REPUSH_BRANCH,
  syncDevelop,
} from "./repush.js";
import {
  type CardSteps,
  judgeAtEnd,
  perCard,
  type Recovery,
} from "./schedule.js";
import type {
  CardState,
  LoopDeps,
  LoopInput,
  RunState,
  RunSummary,
  StopReason,
} from "./types.js";

const realWait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Only waits while another card is going, so it never keeps the process alive itself. */
const lanePause = (ms: number) =>
  new Promise<void>((r) => void setTimeout(r, ms).unref());
/** A card that found no room looks again this often: the CPU may only have been busy. */
const ROOM_AGAIN_MS = 60_000;
/** This many failed cards one after another end the run: the fault is likely not theirs. */
const MAX_IN_A_ROW = 3;

/**
 * Runs approved cards in up to three lanes, each after the cards it depends on and never
 * beside one whose files in scope overlap its own. What writes the integration branch,
 * the main checkout or refs takes turns; building, checks and reviews go side by side. A
 * held card never stops the run: infrastructure trouble is cleaned up and retried once,
 * then holds only that card; a question or a scope hold also holds the cards that depend
 * on it. The review budget is the owner's reading: when it is full only the cards that end
 * in a pull request are left for the next run. The run stops on a budget (cards, time,
 * usage limit), on cards failing in a row, or when no card is left to run. State goes to disk before and after each step, so `resume` can
 * pick up after a crash. At the end it writes the report and one batched question list.
 */
export async function runLoop(
  deps: LoopDeps,
  input: LoopInput,
  resumeState?: RunState,
): Promise<RunSummary> {
  const now = deps.pipeline.now;
  const wait = deps.wait ?? realWait;
  const integration = input.config.integration ?? REPUSH_BRANCH;
  const base = input.base ?? integration;
  const sessionStart = now();
  const { statePath, reportPath, questionsPath } = loopPaths(input);
  const state: RunState = resumeState ?? freshState(input, sessionStart);
  state.status = "running";
  const lanes = Math.min(
    MAX_LANES,
    Math.max(1, input.lanes ?? state.lanes ?? MAX_LANES),
  );
  state.lanes = lanes;
  const turns = createTurns();
  delete state.stopReason;
  delete state.stopDetail;
  const announce = (cardId: string, o: Outcome): void =>
    announceOutcome(emit, cardId, o);
  const records = createRecords({
    store: deps.store,
    repoPath: input.repoPath,
    runId: state.runId,
    now,
  });
  const emit = (event: RunEvent): void => {
    emitSafely(deps.emit, event);
    records.event(event);
  };
  const note = (cardId: string, detail: string): void =>
    emit({ type: "note", cardId, detail });

  // One write at a time, each of the state as it is by then: two lanes save the same file.
  const write = createTurn();
  const save = (): Promise<void> =>
    write(() =>
      deps.store.writeAtomic(statePath, `${JSON.stringify(state, null, 2)}\n`),
    );
  const writeReport = (): Promise<void> =>
    write(() =>
      deps.store.writeAtomic(reportPath, renderReport(state, questionsPath)),
    );
  const care = createMachineCare({
    deps,
    repoPath: input.repoPath,
    state,
    wait,
    note,
    save,
    turns,
  });
  const pipelineFor = (cs: CardState): PipelineDeps => ({
    ...deps.pipeline,
    proc: care.procFor(cs.card.cardId),
    emit,
    turns,
  });
  const preflight =
    deps.preflightFn ??
    ((i: PreflightInput) => runPreflight(deps.preflight, i));
  const runCardFn: NonNullable<LoopDeps["runCardFn"]> =
    deps.runCardFn ?? runCard;

  const finishCard = async (cs: CardState): Promise<void> => {
    cs.step = "report";
    await save();
    await writeReport();
    if (cs.outcome?.kind === "merged") {
      cs.step = "cleanup";
      await save();
      const c = await turns.git(() =>
        cleanupMerged(
          deps.pipeline.git,
          { repoPath: input.repoPath, cardId: cs.card.cardId, base },
          deps.pipeline.fs,
        ),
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

  const holdWithoutRun = async (cs: CardState, o: Outcome): Promise<void> => {
    cs.outcome = o;
    announce(cs.card.cardId, o);
    cs.status = "done";
    await finishCard(cs);
  };

  const repush = async (cs: CardState, sha: string): Promise<boolean> => {
    const r = await turns.git(() =>
      repushDevelop(deps.pipeline.git, {
        repoPath: input.repoPath,
        base,
        mergeSha: sha,
        integration,
      }),
    );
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

  const countDelivered = (cs: CardState): void => {
    records.delivered(cs);
    state.usage.cards += 1;
    state.usage.reviewableLines += cs.lines ?? 0;
  };

  /** Drops unfinished work before a rebuild; an answered card carries on from its own. */
  const dropWork = async (cs: CardState): Promise<void> => {
    if (cs.answers) return;
    await turns.git(() =>
      discardCardWork(
        deps.pipeline.git,
        input.repoPath,
        cs.card.cardId,
        deps.pipeline.fs,
      ),
    );
  };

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
      cs.lines = await cardLines(deps.pipeline.git, input.repoPath, base, cs);
      countDelivered(cs);
      announce(cs.card.cardId, cs.outcome);
      await finishCard(cs);
      return "finished";
    }
    if (cs.step === "pre-checked") return "judge";
    if (b.state === "unmerged") await dropWork(cs);
    delete cs.outcome;
    cs.status = "pending";
    delete cs.step;
    await save();
    return "restart";
  };

  const checkBefore = (cs: CardState, going: readonly CardState[]) =>
    turns.git(() =>
      preflight(preflightInput(input, base, state, cs, going.length)),
    );

  const preflightCard: CardSteps["gate"] = async (cs, going) => {
    for (let attempt = 0; ; attempt++) {
      const pf = await checkBefore(cs, going);
      if (pf.ok) return undefined;
      const failed = pf.results.filter((r) => r.status === "fail");
      if (failed.some((r) => r.spent)) return "later";
      // The cards going take the slot: when they end there may be one.
      if (going.length > 0 && failed.some((r) => r.id === "slots"))
        return "wait";
      const detail = failed.map((r) => `${r.id}: ${r.reason}`).join("; ");
      const card = failed.find((r) => r.id === "card");
      if (card) {
        await holdWithoutRun(cs, {
          kind: "held",
          reason: "card-refused",
          detail: `${card.id}: ${card.reason}`,
        });
        return "skip";
      }
      if (attempt > 0) {
        await holdWithoutRun(cs, { kind: "held", reason: "preflight", detail });
        return "skip";
      }
      note(cs.card.cardId, `preflight: ${detail}`);
      await care.recoverMachine(cs, {
        dirty: failed.some((r) => r.id === "clean-checkout"),
        noSlot: failed.some((r) => r.id === "slots"),
      });
    }
  };

  const cardInput = (cs: CardState): CardRunInput =>
    cardRunInput(input, base, cs);
  const buildFn = deps.buildCardFn ?? buildCard;
  const attachFn = deps.attachCardFn ?? attachCard;
  const sessions = new Map<string, CardSession>();

  const runOnce = (cs: CardState): Promise<CardRunResult> =>
    care.watch(cs, () => runCardFn(pipelineFor(cs), cardInput(cs)));

  const markRunning = async (cs: CardState): Promise<void> => {
    cs.status = "running";
    cs.step = "run";
    await save();
    emit({ type: "card-started", cardId: cs.card.cardId });
  };

  const execCard = async (cs: CardState): Promise<{ stop?: StopReason }> => {
    await markRunning(cs);
    return settle(cs, await retry(cs, await runOnce(cs)));
  };

  const retryCtx: RetryContext = {
    announce,
    inspect: (cs) =>
      inspectCardBranch(
        deps.pipeline.git,
        input.repoPath,
        cs.card.cardId,
        base,
      ),
    repush,
    recoverMachine: async (cs, drop) => {
      if (drop && cs.answers) await clearLeftBranch(cs);
      await care.recoverMachine(cs, {
        dirty: await care.mainCheckoutDirty(),
        ...(drop && !cs.answers ? { dropWork: true } : {}),
      });
    },
    mergeLow: (cs) => {
      const branch = `card/${cs.card.cardId}`;
      const { git } = deps.pipeline;
      return turns.deliver(() =>
        turns.git(async () => {
          const has = ["merge-base", "--is-ancestor", base, branch];
          return (await git.run(has, input.repoPath)).code === 0
            ? mergeLow(deps.pipeline, input.repoPath, branch, base, integration)
            : undefined;
        }),
      );
    },
    attach: (cs) => attachFn(pipelineFor(cs), cardInput(cs)),
    rebuild: runOnce,
  };
  const retry = (cs: CardState, first: CardRunResult) =>
    retryInfra(retryCtx, cs, first);

  const leaveRunningForResume = async (): Promise<{ stop: StopReason }> => {
    await save();
    await writeReport();
    return { stop: "usage-limit" };
  };

  let inARow = 0;
  const settle = async (
    cs: CardState,
    { result, spent }: { result: CardRunResult; spent: number },
  ): Promise<{ stop?: StopReason }> => {
    const { cardId } = cs.card;
    sessions.delete(cardId);
    cs.outcome = result.outcome;
    cs.costUsd = (cs.costUsd ?? 0) + spent;
    cs.fixRounds = result.fixRounds;
    if (result.fixRoundKinds) cs.fixRoundKinds = result.fixRoundKinds;
    if (result.notes) cs.notes = result.notes;
    if (result.skills) cs.skills = result.skills;
    announce(cardId, result.outcome);
    if (
      result.outcome.kind === "stopped" &&
      result.outcome.reason === "usage-limit"
    )
      return leaveRunningForResume();
    cs.lines = await cardLines(deps.pipeline.git, input.repoPath, base, cs);
    if (delivered(cs.outcome)) countDelivered(cs);
    await finishCard(cs);
    if (!isFailure(cs.outcome)) inARow = 0;
    else if (++inARow >= MAX_IN_A_ROW) {
      state.stopDetail = `${inARow} cards in a row failed; the last was ${cardId}`;
      return { stop: "failing" };
    }
    return {};
  };

  let synced = false;
  const syncBase = async (): Promise<StopReason | undefined> => {
    if (synced || !mayRepush(base, integration)) return undefined;
    synced = true;
    const sync = await turns.git(() =>
      syncDevelop(deps.pipeline.git, {
        repoPath: input.repoPath,
        base,
        fastForward: true,
        integration,
      }),
    );
    if (sync.status !== "diverged" && sync.status !== "fetch-failed")
      return undefined;
    state.stopDetail = sync.detail;
    return "develop-hold";
  };

  const beforeCard: CardSteps["beforeCard"] = async (rec, going) => {
    if (rec === "hold") return { stop: "develop-hold" };
    // Each of these may still be delivered, so each counts against the card cap.
    const undelivered = new Set([...waitingForJudge(state), ...going]).size;
    const usage = {
      ...state.usage,
      cards: state.usage.cards + undelivered,
    };
    const stop =
      limitStop(input.limits, { ...state, usage }, now() - sessionStart) ??
      (await syncBase());
    if (stop === "card-cap" && going.length > 0) return "wait";
    return stop && { stop };
  };

  const clearLeftBranch = async (cs: CardState): Promise<void> => {
    const tag = await turns.git(() =>
      keepLeftBranchOf(deps.pipeline, cs, {
        repoPath: input.repoPath,
        base,
        runId: state.runId,
      }),
    );
    if (tag)
      note(
        cs.card.cardId,
        `kept the earlier card/${cs.card.cardId} as tag ${tag}`,
      );
  };

  const gate: CardSteps["gate"] = async (cs, going) => {
    await care.sweepEarlier();
    const { git } = deps.pipeline;
    const at = { repoPath: input.repoPath, base, cards: state.cards };
    const { on, problem } = await stackOn(git, at, cs);
    const blocked = (await dependencyProblem(git, at, cs)) ?? problem;
    if (on) cs.stackedOn = on;
    if (blocked) {
      await holdWithoutRun(cs, {
        kind: "held",
        reason: "parent-held",
        detail: blocked,
      });
      return "skip";
    }
    const pf = await preflightCard(cs, going);
    if (pf) return pf;
    if (cs.status === "pending" && !cs.answers) await clearLeftBranch(cs);
    return undefined;
  };

  const execBuild = async (cs: CardState): Promise<{ stop?: StopReason }> => {
    await markRunning(cs);
    const b: BuildResult = await care.watch(cs, () =>
      buildFn(pipelineFor(cs), cardInput(cs)),
    );
    if (b.stage === "done") return settle(cs, await retry(cs, b.result));
    sessions.set(cs.card.cardId, b.session);
    cs.step = "pre-checked";
    await save();
    await writeReport();
    return {};
  };

  const execJudge = async (cs: CardState): Promise<{ stop?: StopReason }> => {
    await care.sweepEarlier();
    const s =
      sessions.get(cs.card.cardId) ??
      (await attachFn(pipelineFor(cs), cardInput(cs)));
    if (!s) {
      note(cs.card.cardId, "its worktree is gone; building it again");
      await dropWork(cs);
      await markRunning(cs);
      return settle(cs, await retry(cs, await runOnce(cs)));
    }
    const r = await care.watch(cs, () => s.judgeAndDeliver());
    return settle(cs, await retry(cs, r));
  };

  const steps: CardSteps = {
    state,
    lanes,
    pause: () => (deps.wait ?? lanePause)(ROOM_AGAIN_MS),
    recover,
    beforeCard,
    gate,
    hasRoom: async (cs, going) =>
      going.length === 0 ||
      !(await checkBefore(cs, going)).results.some(
        (r) => r.id === "slots" && r.status === "fail",
      ),
    execCard,
    execBuild,
    execJudge,
    holdUnfinished: async (cs) =>
      holdWithoutRun(cs, {
        kind: "held",
        reason: "parent-held",
        detail:
          (await dependencyProblem(
            deps.pipeline.git,
            { repoPath: input.repoPath, base, cards: state.cards },
            cs,
          )) ?? "its dependencies did not finish in this run",
      }),
  };

  await save();
  // The answers are in run.json now. Off the list, none can be read as the answer to a
  // later question.
  if (state.cards.some((c) => c.answers))
    await writeQuestions(deps.store, questionsPath, state);
  const stop: StopReason | undefined =
    input.config.review === "end"
      ? await judgeAtEnd(steps)
      : await perCard(steps);

  state.status = stop ? "stopped" : "complete";
  if (stop) state.stopReason = stop;
  if (stop === "review-budget") state.stopDetail = keptBack(state);
  await save();
  await writeReport();
  await writeQuestions(deps.store, questionsPath, state);
  const reason: StopReason = stop ?? "complete";
  emit({ type: "run-stopped", reason });
  await records.flush();
  return summarize(state, reason);
}

/** Picks up a saved run: each card it left unfinished, at the step that one was on. */
export function resume(
  deps: LoopDeps,
  input: LoopInput,
  state: RunState,
): Promise<RunSummary> {
  return runLoop(deps, input, state);
}
