import { join } from "node:path";

import type { ProcessRunner } from "../pipeline/types.js";
import { worktreeRoot } from "../pipeline/worktree.js";
import {
  findLeftovers,
  norm,
  type ProcessTable,
  type ProcInfo,
  sweepLeftovers,
} from "./leftovers.js";
import type { StateStore } from "./types.js";

/** A process by pid and start time (ms). Windows reuses pids; the pair is never reused. */
export interface ProcMark {
  pid: number;
  at: number;
}

/**
 * `.rachetari/run-procs.json`: the runner of the current run and what it has running. A
 * run that ends by itself clears it, so a runner named here is alive or crashed.
 */
export interface RunProcs {
  v: 1;
  runner?: ProcMark;
  children: ProcMark[];
}

export const runProcsPath = (repoPath: string): string =>
  join(repoPath, ".rachetari", "run-procs.json");

/** Parses the file; undefined for a missing or unusable one. */
export function parseRunProcs(text: string | undefined): RunProcs | undefined {
  if (!text) return undefined;
  try {
    const p = JSON.parse(text) as { v?: number; children?: unknown };
    return p.v === 1 && Array.isArray(p.children)
      ? (p as unknown as RunProcs)
      : undefined;
  } catch {
    return undefined;
  }
}

/** Records this run's processes on disk, so the next run can stop what a crash leaves. */
export function trackRunProcs(
  deps: { store: StateStore; now: () => number },
  repoPath: string,
  runner: ProcMark,
) {
  const children = new Map<number, ProcMark>();
  let last: Promise<unknown> = Promise.resolve();
  const write = (p: RunProcs): Promise<void> => {
    const next = last.then(() =>
      deps.store.writeAtomic(runProcsPath(repoPath), `${JSON.stringify(p)}\n`),
    );
    last = next.catch(() => undefined);
    return next;
  };
  const save = () => write({ v: 1, runner, children: [...children.values()] });
  return {
    start: save,
    end: () => write({ v: 1, children: [] }),
    /** `inner`, with every process it starts on the record until it ends. */
    record: (inner: ProcessRunner): ProcessRunner => ({
      async run(spec) {
        let started: number | undefined;
        try {
          return await inner.run({
            ...spec,
            onSpawn: (pid) => {
              started = pid;
              children.set(pid, { pid, at: deps.now() });
              void save().catch(() => undefined);
              spec.onSpawn?.(pid);
            },
          });
        } finally {
          if (started !== undefined && children.delete(started))
            void save().catch(() => undefined);
        }
      },
    }),
  };
}

/** How far a recorded start and the process table's may differ: `ps` rounds to a second. */
const SLACK_MS = 5_000;

const list = (ps: Array<{ pid: number; cmd: string }>): string =>
  ps.map((p) => `${p.pid} (${p.cmd.slice(0, 80)})`).join(", ");

/**
 * Before a run starts: refuses while an earlier one is alive, and stops what a crashed one
 * left running, so two builders never share a worktree. It stops only a process the
 * crashed run started (same pid, same start time) with everything under it, and an orphan
 * of one that names a card's worktree. An orphan it can't place is reported, not stopped.
 */
export async function stopEarlierRun(
  deps: {
    store: StateStore;
    procs: ProcessTable;
    wait: (ms: number) => Promise<void>;
    self: number;
  },
  repoPath: string,
): Promise<{ ok: true; notes: string[] } | { ok: false; reason: string }> {
  const saved = parseRunProcs(
    await deps.store.readText(runProcsPath(repoPath)),
  );
  if (!saved?.runner) return { ok: true, notes: [] };
  const no = (reason: string) => ({ ok: false as const, reason });
  const now = await deps.procs.processes();
  if (now.length === 0)
    return no(
      "an earlier run did not end cleanly, and the process list can't be read to see what it left running; check by hand, then delete .rachetari/run-procs.json",
    );
  const byPid = new Map(now.map((p) => [p.pid, p]));
  const near = (p: ProcInfo, m: ProcMark): boolean =>
    p.startedAt !== undefined && Math.abs(p.startedAt - m.at) <= SLACK_MS;
  /** The recorded process still runs, or nothing shows that it doesn't. */
  const maybe = (m: ProcMark): boolean => {
    const p = byPid.get(m.pid);
    return p !== undefined && (p.startedAt === undefined || near(p, m));
  };
  if (saved.runner.pid !== deps.self && maybe(saved.runner))
    return no(
      `a run is already going here (pid ${saved.runner.pid}); wait for it, or stop it first`,
    );
  if (saved.children.length === 0) return { ok: true, notes: [] };

  const unknown = saved.children.filter(
    (m) => maybe(m) && byPid.get(m.pid)?.startedAt === undefined,
  );
  const first = Math.min(...saved.children.map((m) => m.at)) - SLACK_MS;
  const before = new Set(
    now
      .filter((p) => p.startedAt === undefined || p.startedAt < first)
      .map((p) => p.pid),
  );
  const under = (table: ProcInfo[], marks: ProcMark[]) =>
    findLeftovers({
      before,
      now: table,
      listeners: [],
      roots: new Set(marks.map((m) => m.pid)),
      worktree: "",
      self: deps.self,
    });
  const alive = saved.children.filter((m) => {
    const p = byPid.get(m.pid);
    return p !== undefined && near(p, m);
  });
  const gone = saved.children.filter((m) => !byPid.has(m.pid));
  const worktrees = `${norm(worktreeRoot(repoPath))}/`;
  const orphans = under(now, gone);
  const placed = orphans.filter((o) => norm(o.cmd).includes(worktrees));
  const swept = await sweepLeftovers(
    deps.procs,
    [...under(now, alive), ...placed],
    deps.wait,
  );
  const still = [...swept.stillRunning, ...unknown.map((m) => m.pid)];
  if (still.length > 0)
    return no(
      `the earlier run crashed and left pid ${still.join(", ")} running, which could not be stopped; stop it by hand, then run again`,
    );
  const live = new Set((await deps.procs.processes()).map((p) => p.pid));
  const left = orphans.filter((o) => !placed.includes(o) && live.has(o.pid));
  return {
    ok: true,
    notes: [
      ...(swept.killed > 0
        ? [`stopped ${swept.killed} process(es) the crashed run left running`]
        : []),
      ...(left.length > 0
        ? [`maybe left by the crashed run, not stopped: ${list(left)}`]
        : []),
    ],
  };
}
