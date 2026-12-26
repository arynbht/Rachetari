import { createTurn, type Turns } from "../pipeline/turns.js";
import { worktreePath } from "../pipeline/worktree.js";
import { userChanges } from "../preflight/checks.js";
import { createCardProcs } from "./card-procs.js";
import { discardCardWork } from "./cleanup.js";
import { findLeftovers, sweepLeftovers } from "./leftovers.js";
import { createRamUse } from "./ram-use.js";
import type { CardState, LoopDeps, RunState } from "./types.js";

const SLOT_WAIT_MS = 60_000;

export interface MachineTrouble {
  dirty?: boolean;
  noSlot?: boolean;
  dropWork?: boolean;
}

/** Puts the main checkout's changes in a named stash; says what it did. */
async function stashMainCheckout(
  deps: LoopDeps,
  repoPath: string,
  state: RunState,
  cs: CardState,
): Promise<string> {
  const msg = `rachetari ${state.runId} before ${cs.card.cardId}`;
  const r = await deps.pipeline.git.run(
    [
      "stash",
      "push",
      "--include-untracked",
      "-m",
      msg,
      "--",
      ".",
      ":(exclude).rachetari",
    ],
    repoPath,
  );
  if (r.stdout.startsWith("No local changes"))
    return "found the main checkout clean by then (another card stashed it)";
  if (r.code === 0) state.stashes = [...(state.stashes ?? []), msg];
  return r.code === 0
    ? `stashed the main checkout's changes as "${msg}" (git stash list; git stash pop to restore)`
    : `stash failed: ${r.stderr.trim().slice(0, 200)}`;
}

/**
 * The loop's care of the machine: it tracks what each card spawns, stops
 * what a card leaves running, measures the RAM a card uses, and recovers from
 * infrastructure trouble before the one retry. Several cards may be going at once, so
 * everything is kept per card.
 */
export function createMachineCare(ctx: {
  deps: LoopDeps;
  repoPath: string;
  state: RunState;
  wait: (ms: number) => Promise<void>;
  note: (cardId: string, detail: string) => void;
  save: () => Promise<void>;
  turns: Turns;
}) {
  const { deps, repoPath, state, wait, note, save, turns } = ctx;
  const procs = createCardProcs(deps.pipeline.proc);
  const going = new Set<CardState>();
  const os = deps.preflight?.os;
  const ram =
    os &&
    createRamUse(
      () => os.freeRamGb(),
      (share) => {
        state.usage.agentRamGb = Math.max(state.usage.agentRamGb ?? 0, share);
      },
    );

  const sweeps = createTurn();
  /** Tries again what an ended card's own sweep could not stop. */
  const sweepEarlier = (): Promise<void> =>
    sweeps(async () => {
      if (!deps.procs) return;
      for (const c of state.cards) {
        const clear =
          c.sweep?.stillRunning.length === 0 && c.sweep.busyPorts.length === 0;
        if (going.has(c) || !c.leftovers?.length || clear) continue;
        const r = await sweepLeftovers(deps.procs, c.leftovers, wait, () =>
          procs.inUse(c.card.cardId),
        );
        c.sweep = r;
        if (r.stillRunning.length || r.busyPorts.length)
          note(
            c.card.cardId,
            `left running after the sweep: pids ${r.stillRunning.join(", ") || "none"}; ports ${r.busyPorts.join(", ") || "none"}`,
          );
      }
      await save();
    });

  const sweepCard = async (
    cs: CardState,
    before: Set<number>,
  ): Promise<void> => {
    // An unreadable table at the start says nothing about whose a process is: stop none.
    if (!deps.procs || before.size === 0) return;
    const { cardId } = cs.card;
    const found = findLeftovers({
      before,
      now: await deps.procs.processes(),
      listeners: await deps.procs.listeners(),
      roots: procs.of(cardId),
      others: procs.ofOthers(cardId),
      worktree: worktreePath(repoPath, cardId),
      self: process.pid,
    });
    if (found.length === 0) return;
    cs.leftovers = [...(cs.leftovers ?? []), ...found];
    cs.sweep = await sweepLeftovers(deps.procs, found, wait, () =>
      procs.ofOthers(cardId),
    );
    note(
      cardId,
      `stopped ${cs.sweep.killed} process(es) it left running: ${found.map((f) => `${f.pid}${f.ports.length ? ` (port ${f.ports.join(", ")})` : ""}`).join(", ")}`,
    );
    await save();
  };

  const watch = async <T>(
    cs: CardState,
    body: () => Promise<T>,
  ): Promise<T> => {
    going.add(cs);
    procs.forget(cs.card.cardId);
    const before = new Set(
      deps.procs ? (await deps.procs.processes()).map((p) => p.pid) : [],
    );
    ram?.cardStarted();
    try {
      return await body();
    } finally {
      ram?.cardEnded();
      await sweepCard(cs, before);
      procs.forget(cs.card.cardId);
      going.delete(cs);
    }
  };

  const mainCheckoutDirty = async (): Promise<boolean> => {
    const s = await turns.git(() =>
      deps.pipeline.git.run(["status", "--porcelain"], repoPath),
    );
    return userChanges(s.stdout).length > 0;
  };

  const recoverMachine = async (
    cs: CardState,
    trouble: MachineTrouble,
  ): Promise<void> => {
    const did: string[] = [];
    await sweepEarlier();
    did.push("swept leftover processes");
    if (trouble.dirty)
      did.push(
        await turns.git(() => stashMainCheckout(deps, repoPath, state, cs)),
      );
    if (trouble.noSlot) {
      await wait(SLOT_WAIT_MS);
      did.push(
        `waited ${SLOT_WAIT_MS / 1000}s for this machine to have room (free RAM or CPU)`,
      );
    }
    if (trouble.dropWork) {
      await turns.git(() =>
        discardCardWork(
          deps.pipeline.git,
          repoPath,
          cs.card.cardId,
          deps.pipeline.fs,
        ),
      );
      did.push("dropped the card's worktree and branch");
    }
    cs.recovered = [...(cs.recovered ?? []), ...did];
    note(cs.card.cardId, `infra: ${did.join("; ")}; retrying once`);
    await save();
  };

  return {
    procFor: procs.runnerFor,
    sweepEarlier,
    watch,
    mainCheckoutDirty,
    recoverMachine,
  };
}
