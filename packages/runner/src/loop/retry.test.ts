import { describe, expect, it } from "vitest";
import type { CardSession } from "../pipeline/run-card.js";
import type { CardRunResult, HeldReason, Outcome } from "../pipeline/types.js";
import { retryInfra, type RetryContext } from "./retry.js";
import type { CardState } from "./types.js";

const merged: Outcome = { kind: "merged", sha: "m1" };
const held = (reason: HeldReason): Outcome => ({
  kind: "held",
  reason,
  detail: "x",
});
const result = (outcome: Outcome, extra: Partial<CardRunResult> = {}) =>
  ({
    cardId: "a",
    outcome,
    agents: [],
    fixRounds: 0,
    startedAt: 0,
    endedAt: 1,
    ...extra,
  }) as CardRunResult;
const card = (): CardState => ({
  card: {
    cardId: "a",
    cardPath: "cards/a.md",
    cardText: "",
    filesInScope: [],
    gate: "low",
  },
  status: "running",
});

function ctx(o: { attached?: boolean } = {}) {
  const log: string[] = [];
  const session: CardSession = {
    cardId: "a",
    judgeAndDeliver: () => {
      log.push("judge");
      return Promise.resolve(result(merged));
    },
    deliver: (sha) => {
      log.push(`deliver ${sha}`);
      return Promise.resolve(result(merged));
    },
  };
  const c: RetryContext = {
    announce: () => undefined,
    inspect: () => Promise.resolve({ state: "not-merged" }),
    repush: () => Promise.resolve(true),
    recoverMachine: (_cs, dropWork) => {
      log.push(dropWork ? "drop work" : "recover");
      return Promise.resolve();
    },
    mergeLow: () => {
      log.push("merge");
      return Promise.resolve(merged);
    },
    attach: () => Promise.resolve(o.attached === false ? undefined : session),
    rebuild: () => {
      log.push("rebuild");
      return Promise.resolve(result(merged));
    },
  };
  return { c, log };
}

describe("retryInfra", () => {
  it("delivers a failed push again without a new review or a rebuild", async () => {
    const { c, log } = ctx();
    const cs = card();
    const r = await retryInfra(
      c,
      cs,
      result(held("pr-failed"), { reviewedSha: "r1" }),
    );
    expect(log).toEqual(["deliver r1"]);
    expect(r.result.outcome).toEqual(merged);
    expect(cs.recovered).toEqual(["delivered again without a new review"]);
  });

  it("reviews an unusable review again on the same build", async () => {
    const { c, log } = ctx();
    await retryInfra(c, card(), result(held("review-unusable")));
    expect(log).toEqual(["judge"]);
  });

  it("rebuilds when the worktree is gone", async () => {
    const { c, log } = ctx({ attached: false });
    await retryInfra(
      c,
      card(),
      result(held("push-failed"), { reviewedSha: "r1" }),
    );
    expect(log).toEqual(["drop work", "rebuild"]);
  });

  it("rebuilds after other infrastructure trouble", async () => {
    const { c, log } = ctx();
    await retryInfra(c, card(), result(held("worktree-failed")));
    expect(log).toEqual(["drop work", "rebuild"]);
  });

  it("retries once, and never a hold that isn't infrastructure", async () => {
    const { c, log } = ctx();
    const cs = { ...card(), retries: 1 };
    await retryInfra(c, cs, result(held("worktree-failed")));
    await retryInfra(c, card(), result(held("review-blocked")));
    expect(log).toEqual([]);
  });
});
