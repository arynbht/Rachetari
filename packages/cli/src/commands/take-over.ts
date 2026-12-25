import {
  type ProcessTable,
  stopEarlierRun,
  type StateStore,
  trackRunProcs,
} from "@arynbht/rachetari-runner";

interface TakeOverEnv {
  store: StateStore;
  now(): number;
  err(text: string): void;
  /** Without it, an earlier run can't be seen and is not looked for. */
  procs?: ProcessTable;
}

/** Stops what a crashed run left, or refuses; then puts this run's processes on record. */
export async function takeOver(env: TakeOverEnv, repo: string) {
  if (env.procs) {
    const earlier = await stopEarlierRun(
      {
        store: env.store,
        procs: env.procs,
        wait: (ms) => new Promise((r) => setTimeout(r, ms)),
        self: process.pid,
      },
      repo,
    );
    if (!earlier.ok) return earlier;
    for (const n of earlier.notes) env.err(`· ${n}\n`);
  }
  const tracked = trackRunProcs(env, repo, {
    pid: process.pid,
    at: Math.round(env.now() - process.uptime() * 1000),
  });
  await tracked.start();
  return { ok: true as const, tracked };
}
