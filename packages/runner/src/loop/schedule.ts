import {
  type Begun,
  type LaneRules,
  runInLanes,
  scopesOverlap,
} from "./lanes.js";
import { waitingForJudge, waitsInRun } from "./loop-helpers.js";
import type { CardState, RunState, StopReason } from "./types.js";

/** Where a card the last run left unfinished picks up. */
export type Recovery = "finished" | "hold" | "restart" | "judge";

type Going = readonly CardState[];
type Ended = Promise<{ stop?: StopReason }>;

/** The run loop's steps for one card; `going` is the cards in the other lanes. */
export interface CardSteps {
  state: RunState;
  lanes: number;
  pause: LaneRules["pause"];
  recover(cs: CardState): Promise<Recovery>;
  /** The run's own limits; `wait` when only the cards going stand in the way. */
  beforeCard(
    rec: Recovery,
    going: Going,
  ): Promise<{ stop: StopReason } | "wait" | undefined>;
  /** The card's dependencies and preflight; `later` when the owner's reading is full. */
  gate(
    cs: CardState,
    going: Going,
  ): Promise<{ stop: StopReason } | "skip" | "later" | "wait" | undefined>;
  /** A slot and the RAM for one more card beside the ones going. */
  hasRoom(cs: CardState, going: Going): Promise<boolean>;
  execCard(cs: CardState): Ended;
  execBuild(cs: CardState): Ended;
  execJudge(cs: CardState): Ended;
  holdUnfinished(cs: CardState): Promise<void>;
}

const apart = (cs: CardState, going: Going): boolean =>
  going.every((g) => !scopesOverlap(g.card.filesInScope, cs.card.filesInScope));

const unfinished = (state: RunState): CardState[] =>
  state.cards.filter((c) => c.status !== "done");

/**
 * What is left when nothing more can start. A card the review budget kept back, or one
 * waiting on it, stays pending for the next run; any other is held.
 */
async function leftOver(
  steps: CardSteps,
  later: ReadonlySet<CardState>,
): Promise<StopReason | undefined> {
  const pending = steps.state.cards.filter((c) => c.status === "pending");
  const kept = new Set([...later].filter((c) => pending.includes(c)));
  // In run order, so a card comes after the ones it needs.
  for (const cs of pending) {
    const needs = cs.card.dependsOn ?? [];
    if ([...kept].some((k) => needs.includes(k.card.cardId))) kept.add(cs);
    if (!kept.has(cs)) await steps.holdUnfinished(cs);
  }
  return kept.size > 0 ? "review-budget" : undefined;
}

/** Every card from build to delivery, each after the cards it depends on. */
export async function perCard(
  steps: CardSteps,
): Promise<StopReason | undefined> {
  const { state } = steps;
  for (;;) {
    const later = new Set<CardState>();
    let started = 0;
    const stop = await runInLanes(unfinished(state), {
      lanes: steps.lanes,
      pause: steps.pause,
      fits: (cs, going) => !waitsInRun(state, cs) && apart(cs, going),
      async begin(cs, going) {
        const rec =
          cs.status === "running" ? await steps.recover(cs) : "restart";
        if (rec === "finished") return "skip";
        if (rec !== "judge" && waitsInRun(state, cs)) return "skip";
        const blocked =
          (await steps.beforeCard(rec, going)) ??
          (rec === "judge" ? undefined : await steps.gate(cs, going));
        if (blocked === "later") {
          later.add(cs);
          return "skip";
        }
        if (blocked) return blocked;
        started += 1;
        if (rec === "judge") return judge(steps, cs, going);
        return { work: () => steps.execCard(cs) };
      },
    });
    if (stop) return stop;
    // A card that ended without a pull request may have left room for one kept back.
    if (started === 0 || later.size === 0) return leftOver(steps, later);
  }
}

const judge = async (
  steps: CardSteps,
  cs: CardState,
  going: Going,
): Promise<Begun> =>
  (await steps.hasRoom(cs, going))
    ? { work: () => steps.execJudge(cs) }
    : "wait";

const judgeWaiting = (steps: CardSteps): Promise<StopReason | undefined> =>
  runInLanes(waitingForJudge(steps.state), {
    lanes: steps.lanes,
    pause: steps.pause,
    fits: apart,
    begin: (cs, going) => judge(steps, cs, going),
  });

/** Builds and pre-checks every card whose dependencies are met. */
async function buildWave(steps: CardSteps): Promise<{
  built: number;
  later: ReadonlySet<CardState>;
  stop: StopReason | undefined;
}> {
  const { state } = steps;
  const later = new Set<CardState>();
  let built = 0;
  const stop = await runInLanes(unfinished(state), {
    lanes: steps.lanes,
    pause: steps.pause,
    fits: apart,
    async begin(cs, going) {
      if (cs.status === "running") {
        const rec = await steps.recover(cs);
        if (rec === "hold") return { stop: "develop-hold" };
        if (rec === "finished" || rec === "judge") return "skip";
      }
      if (waitsInRun(state, cs)) return "skip";
      const blocked =
        (await steps.beforeCard("restart", going)) ??
        (await steps.gate(cs, going));
      if (blocked === "later") {
        later.add(cs);
        return "skip";
      }
      if (blocked) return blocked;
      return {
        work: () => {
          built += 1;
          return steps.execBuild(cs);
        },
      };
    },
  });
  return { built, later, stop };
}

/**
 * In waves: build and pre-check every card whose dependencies are met, then judge and
 * deliver them, then the cards that waited on them. Nobody waits on a reviewer between
 * builds.
 */
export async function judgeAtEnd(
  steps: CardSteps,
): Promise<StopReason | undefined> {
  for (;;) {
    const { built, later, stop } = await buildWave(steps);
    // A card or time cap stops new builds, never the judging of cards already built.
    if (stop && stop !== "card-cap" && stop !== "time-cap") return stop;
    const waiting = waitingForJudge(steps.state).length;
    const judged = await judgeWaiting(steps);
    if (judged ?? stop) return judged ?? stop;
    if (built === 0 && waiting === 0) return leftOver(steps, later);
  }
}
