import { holdClass } from "../pipeline/hold-class.js";
import { mergeLow, runCard } from "../pipeline/run-card.js";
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
import { dependencyProblem, orderByDependencies } from "./dependencies.js";
import { createMachineCare } from "./recovery.js";
import { renderQuestions, renderReport } from "./report.js";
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

const delivered = (o: Outcome | undefined): boolean =>
  o?.kind === "merged" || o?.kind === "pr-opened";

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
    const c = holdClass(o);
    if (c === "question" || c === "scope")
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
function loopPaths(input: LoopInput) {
  const dir = `${input.repoPath}/.rachetari`;
  return {
    statePath: input.statePath ?? `${dir}/run.json`,
    reportPath: input.reportPath ?? `${dir}/run-report.md`,
    questionsPath: input.questionsPath ?? `${dir}/questions.md`,
  };
}

/** A fresh run's state: every card pending, each after the cards it depends on. */
function freshState(input: LoopInput, startedAt: number): RunState {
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

const realWait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * The run loop (refit 4.3, outcome classes from the dinner test). Approved cards, one at a
 * time (one lane), each after the cards it depends on. A held card never stops the run:
 * infrastructure trouble is cleaned up and retried once, then holds only that card; a
 * question or a scope hold also holds the cards that depend on it. The run stops only on
 * a budget (cards, time, review budget, usage limit) or when no card is left to run.
 * State goes to disk before and after each step (4.5), so `resume` can pick up after a
 * crash. At the end it writes the report and one batched question list.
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
  const emit = (event: RunEvent): void => {
    try {
      deps.emit?.(event);
    } catch {
      // a listener must never break a run
    }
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

  /** Report, then cleanup for a merge, each saved before the next. */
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

  /** Records a hold that ran no agent (blocked, refused, preflight) and finishes the card. */
  const holdWithoutRun = async (cs: CardState, o: Outcome): Promise<void> => {
    cs.outcome = o;
    announce(cs.card.cardId, o);
    cs.status = "done";
    await finishCard(cs);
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

  const countDelivered = (cs: CardState): void => {
    state.usage.cards += 1;
    state.usage.reviewableLines += cs.lines ?? 0;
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

  /**
   * Preflight for one card. The review budget stops the run; a refused card is a question;
   * machine trouble is recovered once, then holds only this card.
   */
  const preflightCard = async (
    cs: CardState,
  ): Promise<{ stop?: StopReason; held?: boolean } | undefined> => {
    for (let attempt = 0; ; attempt++) {
      const pf = await preflight(preflightInput(input, state, cs));
      if (pf.ok) return undefined;
      const failed = pf.results.filter((r) => r.status === "fail");
      if (failed.some((r) => r.id === "review-budget"))
        return { stop: "review-budget" };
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

  /** One pass through the pipeline, with the card's leftovers found and RAM measured. */
  const runOnce = (cs: CardState): Promise<CardRunResult> =>
    care.watch(cs, () =>
      runCardFn(pipeline, {
        repoPath: input.repoPath,
        cardId: cs.card.cardId,
        cardPath: cs.card.cardPath,
        filesInScope: cs.card.filesInScope,
        gate: cs.card.gate,
        config: input.config,
        base,
        ...(input.platform ? { platform: input.platform } : {}),
      }),
    );

  /** Runs one card through the pipeline, retrying once after infrastructure trouble. */
  const execCard = async (cs: CardState): Promise<{ stop?: StopReason }> => {
    const { cardId } = cs.card;
    cs.status = "running";
    cs.step = "run";
    await save();
    emit({ type: "card-started", cardId });
    let result = await runOnce(cs);
    let spent = result.agents.reduce((n, a) => n + a.costUsd, 0);
    const o = result.outcome;
    if (holdClass(o) === "infra" && (cs.retries ?? 0) === 0) {
      announce(cardId, o);
      cs.retries = 1;
      const b = await inspectCardBranch(
        deps.pipeline.git,
        input.repoPath,
        cardId,
        base,
      );
      if (b.state === "merged") {
        // Merged locally, push failed: the retry is the push, never a rebuild.
        if (await repush(cs, b.sha)) {
          result = { ...result, outcome: { kind: "merged", sha: b.sha } };
          cs.recovered = [...(cs.recovered ?? []), "pushed the local merge"];
        }
      } else if (
        o.kind === "held" &&
        o.reason === "develop-not-checked-out" &&
        cs.card.gate === "low"
      ) {
        // Built, reviewed and integrated; only the merge met trouble: retry the merge alone.
        await care.recoverMachine(cs, {
          dirty: await care.mainCheckoutDirty(),
        });
        result = {
          ...result,
          outcome: await mergeLow(
            deps.pipeline,
            input.repoPath,
            `card/${cardId}`,
            base,
          ),
        };
      } else {
        await care.recoverMachine(cs, {
          dirty: await care.mainCheckoutDirty(),
          dropWork: true,
        });
        result = await runOnce(cs);
        spent += result.agents.reduce((n, a) => n + a.costUsd, 0);
      }
    }
    cs.outcome = result.outcome;
    cs.costUsd = (cs.costUsd ?? 0) + spent;
    cs.fixRounds = result.fixRounds;
    if (result.fixRoundKinds) cs.fixRoundKinds = result.fixRoundKinds;
    if (result.notes) cs.notes = result.notes;
    announce(cardId, result.outcome);
    if (
      result.outcome.kind === "stopped" &&
      result.outcome.reason === "usage-limit"
    ) {
      // Left `running` at step `run`: a resume restarts it from a fresh builder.
      await save();
      await writeReport();
      return { stop: "usage-limit" };
    }
    // After a merge, base...card is empty: count the merge commit's own change (F12).
    const range =
      cs.outcome.kind === "merged"
        ? [`${cs.outcome.sha}^1`, cs.outcome.sha]
        : [`${base}...card/${cardId}`];
    const numstat = await deps.pipeline.git.run(
      ["diff", "--numstat", ...range],
      input.repoPath,
    );
    cs.lines = numstat.code === 0 ? sumLines(numstat.stdout) : 0;
    if (delivered(cs.outcome)) countDelivered(cs);
    await finishCard(cs);
    return {};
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
  for (const cs of state.cards) {
    if (cs.status === "done") continue;
    const rec: Recovery =
      cs.status === "running" ? await recover(cs) : "restart";
    if (rec === "finished") continue;
    stop = await beforeCard(rec);
    if (stop) break;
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
      continue;
    }
    const pf = await preflightCard(cs);
    if (pf?.stop) {
      stop = pf.stop;
      break;
    }
    if (pf?.held) continue;
    const step = await execCard(cs);
    if (step.stop) {
      stop = step.stop;
      break;
    }
  }

  state.status = stop ? "stopped" : "complete";
  if (stop) state.stopReason = stop;
  await save();
  await writeReport();
  await deps.store.writeAtomic(questionsPath, renderQuestions(state));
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
