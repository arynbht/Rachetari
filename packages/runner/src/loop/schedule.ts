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
  /** The card's dependencies and preflight. */
  gate(
    cs: CardState,
    going: Going,
  ): Promise<{ stop: StopReason } | "skip" | "wait" | undefined>;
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

/** Every card from build to delivery, each after the cards it depends on. */
export function perCard(steps: CardSteps): Promise<StopReason | undefined> {
  const { state } = steps;
  return runInLanes(unfinished(state), {
    lanes: steps.lanes,
    pause: steps.pause,
    fits: (cs, going) => !waitsInRun(state, cs) && apart(cs, going),
    async begin(cs, going) {
      const rec = cs.status === "running" ? await steps.recover(cs) : "restart";
      if (rec === "finished") return "skip";
      const blocked = await steps.beforeCard(rec, going);
      if (blocked) return blocked;
      if (rec === "judge") return judge(steps, cs, going);
      return (
        (await steps.gate(cs, going)) ?? { work: () => steps.execCard(cs) }
      );
    },
  });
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
async function buildWave(
  steps: CardSteps,
): Promise<{ built: number; stop: StopReason | undefined }> {
  const { state } = steps;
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
      if (blocked) return blocked;
      return {
        work: () => {
          built += 1;
          return steps.execBuild(cs);
        },
      };
    },
  });
  return { built, stop };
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
    const { built, stop } = await buildWave(steps);
    // A card or time cap stops new builds, never the judging of cards already built.
    if (stop && stop !== "card-cap" && stop !== "time-cap") return stop;
    const waiting = waitingForJudge(steps.state).length;
    const judged = await judgeWaiting(steps);
    if (judged ?? stop) return judged ?? stop;
    if (built === 0 && waiting === 0) break;
  }
  for (const cs of steps.state.cards)
    if (cs.status === "pending") await steps.holdUnfinished(cs);
  return undefined;
}
