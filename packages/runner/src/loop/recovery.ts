import type { ProcessRunner } from "../pipeline/types.js";
import { worktreePath } from "../pipeline/worktree.js";
import { userChanges } from "../preflight/checks.js";
import { discardCardWork } from "./cleanup.js";
import { findLeftovers, sweepLeftovers } from "./leftovers.js";
import type { CardState, LoopDeps, RunState } from "./types.js";

/** How often free RAM is sampled while a card runs. */
const RAM_SAMPLE_MS = 5_000;
/** How long low RAM gets to recover before the one retry. */
const RAM_WAIT_MS = 60_000;

export interface MachineTrouble {
  dirty?: boolean;
  lowRam?: boolean;
  dropWork?: boolean;
}

/**
 * The loop's care of the machine (dinner test): it tracks what each card spawns, stops
 * what a card leaves running, measures the RAM a card uses, and recovers from
 * infrastructure trouble before the one retry.
 */
export function createMachineCare(ctx: {
  deps: LoopDeps;
  repoPath: string;
  state: RunState;
  wait: (ms: number) => Promise<void>;
  note: (cardId: string, detail: string) => void;
  save: () => Promise<void>;
}) {
  const { deps, repoPath, state, wait, note, save } = ctx;
  // Every process the pipeline spawns for the current card is a root of its leftovers.
  const roots = new Set<number>();
  const proc: ProcessRunner = {
    run: (spec) =>
      deps.pipeline.proc.run({
        ...spec,
        onSpawn: (pid) => {
          roots.add(pid);
          spec.onSpawn?.(pid);
        },
      }),
  };

  /** Kills anything an earlier card left running and checks its ports are free. */
  const sweepEarlier = async (): Promise<void> => {
    if (!deps.procs) return;
    for (const c of state.cards) {
      const clear =
        c.sweep?.stillRunning.length === 0 && c.sweep.busyPorts.length === 0;
      if (!c.leftovers?.length || clear) continue;
      const r = await sweepLeftovers(deps.procs, c.leftovers, wait);
      c.sweep = r;
      if (r.stillRunning.length || r.busyPorts.length)
        note(
          c.card.cardId,
          `left running after the sweep: pids ${r.stillRunning.join(", ") || "none"}; ports ${r.busyPorts.join(", ") || "none"}`,
        );
    }
    await save();
  };

  /** Records and kills what this card left running, before its worktree is cleaned up. */
  const sweepCard = async (
    cs: CardState,
    before: Set<number>,
  ): Promise<void> => {
    if (!deps.procs) return;
    const found = findLeftovers({
      before,
      now: await deps.procs.processes(),
      listeners: await deps.procs.listeners(),
      roots,
      worktree: worktreePath(repoPath, cs.card.cardId),
      self: process.pid,
    });
    if (found.length === 0) return;
    cs.leftovers = [...(cs.leftovers ?? []), ...found];
    cs.sweep = await sweepLeftovers(deps.procs, found, wait);
    note(
      cs.card.cardId,
      `stopped ${cs.sweep.killed} process(es) it left running: ${found.map((f) => `${f.pid}${f.ports.length ? ` (port ${f.ports.join(", ")})` : ""}`).join(", ")}`,
    );
    await save();
  };

  /** Runs `body` for one card: tracks its processes, measures its RAM, sweeps after. */
  const watch = async <T>(
    cs: CardState,
    body: () => Promise<T>,
  ): Promise<T> => {
    roots.clear();
    const before = new Set(
      deps.procs ? (await deps.procs.processes()).map((p) => p.pid) : [],
    );
    const os = deps.preflight?.os;
    const startFree = os?.freeRamGb();
    let minFree = startFree ?? Infinity;
    const sample = () => {
      if (os) minFree = Math.min(minFree, os.freeRamGb());
    };
    const sampler = os ? setInterval(sample, RAM_SAMPLE_MS) : undefined;
    sampler?.unref?.();
    try {
      return await body();
    } finally {
      if (sampler) clearInterval(sampler);
      if (startFree !== undefined) {
        sample();
        const used = Math.max(0, startFree - minFree);
        state.usage.agentRamGb = Math.max(state.usage.agentRamGb ?? 0, used);
      }
      await sweepCard(cs, before);
    }
  };

  const mainCheckoutDirty = async (): Promise<boolean> => {
    const s = await deps.pipeline.git.run(["status", "--porcelain"], repoPath);
    return userChanges(s.stdout).length > 0;
  };

  /** Stashes the main checkout's changes under a named entry, so nothing is lost. */
  const stash = async (cs: CardState): Promise<string> => {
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
    if (r.code === 0) state.stashes = [...(state.stashes ?? []), msg];
    return r.code === 0
      ? `stashed the main checkout's changes as "${msg}" (git stash list; git stash pop to restore)`
      : `stash failed: ${r.stderr.trim().slice(0, 200)}`;
  };

  /**
   * Infrastructure recovery before the one retry: stop leftovers, stash a dirty main
   * checkout, give low RAM a minute, drop the card's work.
   */
  const recoverMachine = async (
    cs: CardState,
    trouble: MachineTrouble,
  ): Promise<void> => {
    const did: string[] = [];
    await sweepEarlier();
    did.push("swept leftover processes");
    if (trouble.dirty) did.push(await stash(cs));
    if (trouble.lowRam) {
      await wait(RAM_WAIT_MS);
      did.push(`waited ${RAM_WAIT_MS / 1000}s for free RAM`);
    }
    if (trouble.dropWork) {
      await discardCardWork(
        deps.pipeline.git,
        repoPath,
        cs.card.cardId,
        deps.pipeline.fs,
      );
      did.push("dropped the card's worktree and branch");
    }
    cs.recovered = [...(cs.recovered ?? []), ...did];
    note(cs.card.cardId, `infra: ${did.join("; ")}; retrying once`);
    await save();
  };

  return { proc, sweepEarlier, watch, mainCheckoutDirty, recoverMachine };
}
