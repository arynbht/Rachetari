import { emitSafely } from "../pipeline/emit.js";
import {
  attachCard,
  buildCard,
  mergeLow,
  runCard,
  type BuildResult,
  type CardSession,
} from "../pipeline/run-card.js";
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
  keepLeftBranch,
} from "./cleanup.js";
import { dependencyProblem } from "./dependencies.js";
import {
  announceOutcome,
  delivered,
  freshState,
  limitStop,
  loopPaths,
  preflightInput,
  sumLines,
  summarize,
  waitingForJudge,
  waitsInRun,
} from "./loop-helpers.js";
import { createRecords } from "./records.js";
import { createMachineCare } from "./recovery.js";
import { renderQuestions, renderReport } from "./report.js";
import { retryInfra, type RetryContext } from "./retry.js";
import { repushDevelop, REPUSH_BRANCH, syncDevelop } from "./repush.js";
import type {
  CardState,
  LoopDeps,
  LoopInput,
  RunState,
  RunSummary,
  StopReason,
} from "./types.js";

type Recovery = "finished" | "hold" | "restart" | "judge";

const realWait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Runs approved cards one at a time (one lane), each after the cards it depends on. A
 * held card never stops the run: infrastructure trouble is cleaned up and retried once,
 * then holds only that card; a question or a scope hold also holds the cards that depend
 * on it. The run stops only on a budget (cards, time, review budget, usage limit) or when
 * no card is left to run. State goes to disk before and after each step, so `resume` can
 * pick up after a crash. At the end it writes the report and one batched question list.
 */
export async function runLoop(
  deps: LoopDeps,
  input: LoopInput,
  resumeState?: RunState,
): Promise<RunSummary> {
  const now = deps.pipeline.now;
  const wait = deps.wait ?? realWait;
  const base = input.base ?? "develop";
  const sessionStart = now();
  const { statePath, reportPath, questionsPath } = loopPaths(input);
  const state: RunState = resumeState ?? freshState(input, sessionStart);
  state.status = "running";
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

  const save = (): Promise<void> =>
    deps.store.writeAtomic(statePath, `${JSON.stringify(state, null, 2)}\n`);
  const writeReport = (): Promise<void> =>
    deps.store.writeAtomic(reportPath, renderReport(state, questionsPath));
  const care = createMachineCare({
    deps,
    repoPath: input.repoPath,
    state,
    wait,
    note,
    save,
  });
  const pipeline = { ...deps.pipeline, proc: care.proc, emit };
  const preflight =
    deps.preflightFn ??
    ((i: PreflightInput) => runPreflight(deps.preflight, i));
  const runCardFn: (
    d: typeof pipeline,
    i: CardRunInput,
  ) => Promise<CardRunResult> = deps.runCardFn ?? runCard;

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

  const holdWithoutRun = async (cs: CardState, o: Outcome): Promise<void> => {
    cs.outcome = o;
    announce(cs.card.cardId, o);
    cs.status = "done";
    await finishCard(cs);
  };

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

  /** The card's changed lines; after a merge, base...card is empty, so the merge's own (F12). */
  const measureLines = async (cs: CardState): Promise<void> => {
    const range =
      cs.outcome?.kind === "merged"
        ? [`${cs.outcome.sha}^1`, cs.outcome.sha]
        : [`${base}...card/${cs.card.cardId}`];
    const numstat = await deps.pipeline.git.run(
      ["diff", "--numstat", ...range],
      input.repoPath,
    );
    cs.lines = numstat.code === 0 ? sumLines(numstat.stdout) : 0;
  };

  const countDelivered = (cs: CardState): void => {
    records.delivered(cs);
    state.usage.cards += 1;
    state.usage.reviewableLines += cs.lines ?? 0;
  };

  const recover = async (cs: CardState): Promise<Recovery> => {
    if (cs.step === "pre-checked") return "judge";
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
      await measureLines(cs);
      countDelivered(cs);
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

  const preflightCard = async (
    cs: CardState,
  ): Promise<{ stop?: StopReason; held?: boolean } | undefined> => {
    for (let attempt = 0; ; attempt++) {
      const pf = await preflight(preflightInput(input, state, cs));
      if (pf.ok) return undefined;
      const failed = pf.results.filter((r) => r.status === "fail");
      if (failed.some((r) => r.spent)) return { stop: "review-budget" };
      const detail = failed.map((r) => `${r.id}: ${r.reason}`).join("; ");
      const card = failed.find((r) => r.id === "card");
      if (card) {
        await holdWithoutRun(cs, {
          kind: "held",
          reason: "card-refused",
          detail: `${card.id}: ${card.reason}`,
        });
        return { held: true };
      }
      if (attempt > 0) {
        await holdWithoutRun(cs, { kind: "held", reason: "preflight", detail });
        return { held: true };
      }
      note(cs.card.cardId, `preflight: ${detail}`);
      await care.recoverMachine(cs, {
        dirty: failed.some((r) => r.id === "clean-checkout"),
        lowRam: failed.some((r) => r.id === "slots"),
      });
    }
  };

  const cardInput = (cs: CardState): CardRunInput => ({
    repoPath: input.repoPath,
    cardId: cs.card.cardId,
    cardPath: cs.card.cardPath,
    filesInScope: cs.card.filesInScope,
    gate: cs.card.gate,
    ...(cs.costUsd ? { spentUsd: cs.costUsd } : {}),
    ...(cs.card.fast ? { fast: { cardText: cs.card.cardText } } : {}),
    config: input.config,
    base,
    ...(input.config.deliver ? { deliver: input.config.deliver } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
  });
  const buildFn = deps.buildCardFn ?? buildCard;
  const attachFn = deps.attachCardFn ?? attachCard;
  const sessions = new Map<string, CardSession>();

  const runOnce = (cs: CardState): Promise<CardRunResult> =>
    care.watch(cs, () => runCardFn(pipeline, cardInput(cs)));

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
    recoverMachine: async (cs, dropWork) =>
      care.recoverMachine(cs, {
        dirty: await care.mainCheckoutDirty(),
        ...(dropWork ? { dropWork } : {}),
      }),
    mergeLow: (cs) =>
      mergeLow(deps.pipeline, input.repoPath, `card/${cs.card.cardId}`, base),
    attach: (cs) => attachFn(pipeline, cardInput(cs)),
    rebuild: runOnce,
  };
  const retry = (cs: CardState, first: CardRunResult) =>
    retryInfra(retryCtx, cs, first);

  const leaveRunningForResume = async (): Promise<{ stop: StopReason }> => {
    await save();
    await writeReport();
    return { stop: "usage-limit" };
  };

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
    announce(cardId, result.outcome);
    if (
      result.outcome.kind === "stopped" &&
      result.outcome.reason === "usage-limit"
    )
      return leaveRunningForResume();
    await measureLines(cs);
    if (delivered(cs.outcome)) countDelivered(cs);
    await finishCard(cs);
    return {};
  };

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
      : (limitStop(
          input.limits,
          {
            ...state,
            usage: {
              ...state.usage,
              cards: state.usage.cards + waitingForJudge(state).length,
            },
          },
          now() - sessionStart,
        ) ?? (await syncBase()));

  const clearLeftBranch = async (cs: CardState): Promise<void> => {
    const { cardId } = cs.card;
    const tag = await keepLeftBranch(deps.pipeline, {
      repoPath: input.repoPath,
      cardId,
      base,
      runId: state.runId,
    });
    if (!tag) return;
    cs.recovered = [
      ...(cs.recovered ?? []),
      `an earlier run's card/${cardId} was kept as tag ${tag}, then rebuilt`,
    ];
    note(cardId, `kept the earlier card/${cardId} as tag ${tag}`);
  };

  const gate = async (
    cs: CardState,
  ): Promise<{ stop?: StopReason; skip?: boolean }> => {
    await care.sweepEarlier();
    const blocked = await dependencyProblem(
      deps.pipeline.git,
      { repoPath: input.repoPath, base, cards: state.cards },
      cs,
    );
    if (blocked) {
      await holdWithoutRun(cs, {
        kind: "held",
        reason: "parent-held",
        detail: blocked,
      });
      return { skip: true };
    }
    const pf = await preflightCard(cs);
    if (pf?.stop) return { stop: pf.stop };
    if (pf?.held) return { skip: true };
    if (cs.status === "pending") await clearLeftBranch(cs);
    return {};
  };

  const execBuild = async (cs: CardState): Promise<{ stop?: StopReason }> => {
    await markRunning(cs);
    const b: BuildResult = await care.watch(cs, () =>
      buildFn(pipeline, cardInput(cs)),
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
      sessions.get(cs.card.cardId) ?? (await attachFn(pipeline, cardInput(cs)));
    if (!s) {
      note(cs.card.cardId, "its worktree is gone; building it again");
      await discardCardWork(
        deps.pipeline.git,
        input.repoPath,
        cs.card.cardId,
        deps.pipeline.fs,
      );
      await markRunning(cs);
      return settle(cs, await retry(cs, await runOnce(cs)));
    }
    const r = await care.watch(cs, () => s.judgeAndDeliver());
    return settle(cs, await retry(cs, r));
  };

  const perCard = async (): Promise<StopReason | undefined> => {
    for (const cs of state.cards) {
      if (cs.status === "done") continue;
      const rec: Recovery =
        cs.status === "running" ? await recover(cs) : "restart";
      if (rec === "finished") continue;
      const stop = await beforeCard(rec);
      if (stop) return stop;
      if (rec === "judge") {
        const j = await execJudge(cs);
        if (j.stop) return j.stop;
        continue;
      }
      const g = await gate(cs);
      if (g.stop) return g.stop;
      if (g.skip) continue;
      const step = await execCard(cs);
      if (step.stop) return step.stop;
    }
    return undefined;
  };

  const holdCardsWithUnfinishedDependencies = async (): Promise<void> => {
    for (const cs of state.cards)
      if (cs.status === "pending")
        await holdWithoutRun(cs, {
          kind: "held",
          reason: "parent-held",
          detail:
            (await dependencyProblem(
              deps.pipeline.git,
              { repoPath: input.repoPath, base, cards: state.cards },
              cs,
            )) ?? "its dependencies did not finish in this run",
        });
  };

  /**
   * In waves: build and pre-check every card whose dependencies are met, then judge and
   * deliver each, then the cards that waited on them. Nobody waits on a reviewer
   * between builds.
   */
  /** A card or time cap stops new builds, never the judging of cards already built. */
  const judgeBuiltThen = async (stop: StopReason): Promise<StopReason> => {
    if (stop !== "card-cap" && stop !== "time-cap") return stop;
    for (const cs of waitingForJudge(state)) {
      const j = await execJudge(cs);
      if (j.stop) return j.stop;
    }
    return stop;
  };

  const judgeAtEnd = async (): Promise<StopReason | undefined> => {
    for (;;) {
      let built = 0;
      for (const cs of state.cards) {
        if (cs.status === "done") continue;
        if (cs.status === "running") {
          const rec = await recover(cs);
          if (rec === "hold") return "develop-hold";
          if (rec === "finished" || rec === "judge") continue;
        }
        if (waitsInRun(state, cs)) continue;
        const stop = await beforeCard("restart");
        if (stop) return judgeBuiltThen(stop);
        const g = await gate(cs);
        if (g.stop) return g.stop;
        if (g.skip) continue;
        const step = await execBuild(cs);
        if (step.stop) return step.stop;
        built += 1;
      }
      const waiting = waitingForJudge(state);
      for (const cs of waiting) {
        const j = await execJudge(cs);
        if (j.stop) return j.stop;
      }
      if (built === 0 && waiting.length === 0) break;
    }
    await holdCardsWithUnfinishedDependencies();
    return undefined;
  };

  await save();
  const stop: StopReason | undefined =
    (input.config.review ?? "end") === "end"
      ? await judgeAtEnd()
      : await perCard();

  state.status = stop ? "stopped" : "complete";
  if (stop) state.stopReason = stop;
  await save();
  await writeReport();
  await deps.store.writeAtomic(questionsPath, renderQuestions(state));
  const reason: StopReason = stop ?? "complete";
  emit({ type: "run-stopped", reason });
  await records.flush();
  return summarize(state, reason);
}

/** Picks up a saved run at the first unfinished card and step. */
export function resume(
  deps: LoopDeps,
  input: LoopInput,
  state: RunState,
): Promise<RunSummary> {
  return runLoop(deps, input, state);
}
