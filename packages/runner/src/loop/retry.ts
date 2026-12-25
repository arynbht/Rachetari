import { failedOnlyAtMerge, holdClass } from "../pipeline/hold-class.js";
import type { CardSession } from "../pipeline/run-card.js";
import type { CardRunResult, Outcome } from "../pipeline/types.js";
import type { CardState } from "./types.js";

/** What the one retry after infrastructure trouble needs from the run loop. */
export interface RetryContext {
  announce(cardId: string, o: Outcome): void;
  /** Where the card's branch stands: merged locally (with the merge's sha), or not. */
  inspect(cs: CardState): Promise<{ state: string; sha?: string }>;
  repush(cs: CardState, sha: string): Promise<boolean>;
  recoverMachine(cs: CardState, dropWork: boolean): Promise<void>;
  /** Undefined when the base has moved since the card's checks: a merge alone won't do. */
  mergeLow(cs: CardState): Promise<Outcome | undefined>;
  /** The card's worktree as a session again; undefined when it is gone. */
  attach(cs: CardState): Promise<CardSession | undefined>;
  rebuild(cs: CardState): Promise<CardRunResult>;
}

const DELIVERY = new Set([
  "push-failed",
  "pr-failed",
  "develop-not-checked-out",
]);
const REVIEW = new Set(["review-unusable", "head-moved-during-review"]);

const cost = (r: CardRunResult): number =>
  r.agents.reduce((n, a) => n + a.costUsd, 0);

const recovered = (cs: CardState, what: string): void => {
  cs.recovered = [...(cs.recovered ?? []), what];
};

/**
 * The one retry after infrastructure trouble, aimed at the step that failed: a local
 * merge is pushed, a failed merge is merged again, a failed push or PR (or a merge whose
 * base has moved since) is delivered again without a new review, an unusable review gets a
 * fresh reviewer on the same build. Anything else drops the card's work and builds it
 * again.
 */
export async function retryInfra(
  ctx: RetryContext,
  cs: CardState,
  first: CardRunResult,
): Promise<{ result: CardRunResult; spent: number }> {
  let result = first;
  let spent = cost(first);
  const o = first.outcome;
  if (holdClass(o) !== "infra" || (cs.retries ?? 0) !== 0)
    return { result, spent };
  ctx.announce(cs.card.cardId, o);
  cs.retries = 1;
  const b = await ctx.inspect(cs);
  if (b.state === "merged" && b.sha) {
    if (await ctx.repush(cs, b.sha)) {
      result = { ...result, outcome: { kind: "merged", sha: b.sha } };
      recovered(cs, "pushed the local merge");
    }
    return { result, spent };
  }
  if (failedOnlyAtMerge(o, cs.card.gate)) {
    await ctx.recoverMachine(cs, false);
    const outcome = await ctx.mergeLow(cs);
    if (outcome) return { result: { ...result, outcome }, spent };
  }
  const reason = "reason" in o ? o.reason : "";
  const session =
    DELIVERY.has(reason) || REVIEW.has(reason)
      ? await ctx.attach(cs)
      : undefined;
  if (session && DELIVERY.has(reason) && first.reviewedSha) {
    result = await session.deliver(first.reviewedSha);
    recovered(cs, "delivered again without a new review");
  } else if (session && REVIEW.has(reason)) {
    result = await session.judgeAndDeliver();
    recovered(cs, "reviewed again on the same build");
  } else {
    await ctx.recoverMachine(cs, true);
    result = await ctx.rebuild(cs);
  }
  spent += cost(result);
  return { result, spent };
}
