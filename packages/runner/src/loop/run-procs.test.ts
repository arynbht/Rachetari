// A run that crashes can leave its builder alive; the next run stops it first (F45).
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createProcessRunner } from "../pipeline/process.js";
import { worktreePath } from "../pipeline/worktree.js";
import {
  createProcessTable,
  type ProcessTable,
  type ProcInfo,
} from "./leftovers.js";
import {
  parseRunProcs,
  runProcsPath,
  stopEarlierRun,
  trackRunProcs,
  type RunProcs,
} from "./run-procs.js";
import { createFileStore } from "./store.js";
import type { StateStore } from "./types.js";

const REPO = "/r/app";
const T = 1_000_000;

function memory(saved?: RunProcs) {
  let text = saved && JSON.stringify(saved);
  const store: StateStore = {
    readText: () => Promise.resolve(text),
    writeAtomic: (_p, t) => Promise.resolve(void (text = t)),
  };
  return { store, read: () => parseRunProcs(text) };
}

async function takeOver(
  children: RunProcs["children"],
  procs: ProcInfo[],
  o: { unkillable?: boolean } = {},
) {
  const killed: number[] = [];
  let live = procs;
  const table: ProcessTable = {
    processes: () => Promise.resolve(live),
    listeners: () => Promise.resolve([]),
    killTree: (pid) => {
      killed.push(pid);
      if (!o.unkillable)
        live = live.filter((p) => p.pid !== pid && p.ppid !== pid);
      return Promise.resolve();
    },
  };
  const { store } = memory({ v: 1, runner: { pid: 100, at: T }, children });
  const wait = () => Promise.resolve();
  const r = await stopEarlierRun(
    { store, procs: table, wait, self: 999 },
    REPO,
  );
  return { r, killed };
}

const owner: ProcInfo = { pid: 5, ppid: 1, cmd: "editor", startedAt: T - 9e6 };
const builder: ProcInfo = {
  pid: 200,
  ppid: 100,
  cmd: "claude -p",
  startedAt: T + 60_000,
};
const mark = { pid: 200, at: T + 60_400 };

describe("stopEarlierRun", () => {
  it("does nothing when the last run ended by itself, or there was none", async () => {
    const procs = { processes: () => Promise.reject(new Error("read")) };
    for (const { store } of [memory(), memory({ v: 1, children: [] })])
      expect(
        await stopEarlierRun(
          {
            store,
            procs: procs as unknown as ProcessTable,
            wait: () => Promise.resolve(),
            self: 1,
          },
          REPO,
        ),
      ).toEqual({ ok: true, notes: [] });
  });

  it("refuses while the earlier run is alive, and stops nothing of it", async () => {
    const runner = { pid: 100, ppid: 1, cmd: "node", startedAt: T + 900 };
    const { r, killed } = await takeOver([mark], [owner, runner, builder]);
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toContain("already going here (pid 100)");
    expect(killed).toEqual([]);
  });

  it("stops a crashed run's builder and what is under it", async () => {
    const shell = { pid: 201, ppid: 200, cmd: "bash", startedAt: T + 70_000 };
    const { r, killed } = await takeOver([mark], [owner, builder, shell]);
    expect(killed).toContain(200);
    expect(killed).not.toContain(5);
    expect(r).toEqual({
      ok: true,
      notes: ["stopped 2 process(es) the crashed run left running"],
    });
  });

  it("stops the builders of every card a crashed run was working on", async () => {
    const pids = [200, 210, 220];
    const { r, killed } = await takeOver(
      pids.map((pid) => ({ ...mark, pid })),
      [owner, ...pids.map((pid) => ({ ...builder, pid }))],
    );
    expect(killed.sort()).toEqual(pids);
    expect(r).toEqual({
      ok: true,
      notes: ["stopped 3 process(es) the crashed run left running"],
    });
  });

  it("leaves a reused pid alone, the runner's and the builder's, with its children", async () => {
    const later = T + 9e6;
    const { r, killed } = await takeOver(
      [mark],
      [
        { pid: 100, ppid: 5, cmd: "browser", startedAt: later },
        { pid: 200, ppid: 5, cmd: "game", startedAt: later },
        { pid: 201, ppid: 200, cmd: "game helper", startedAt: later },
      ],
    );
    expect(r).toEqual({ ok: true, notes: [] });
    expect(killed).toEqual([]);
  });

  it("stops an orphan that names a card's worktree, and only reports any other", async () => {
    const wt = worktreePath(REPO, "T-1");
    const at = { ppid: 200, startedAt: T + 80_000 };
    const { r, killed } = await takeOver(
      [mark],
      [
        owner,
        { pid: 300, cmd: `bash -c "cd ${wt} && pnpm test"`, ...at },
        { pid: 301, cmd: "bash -c something", ...at },
      ],
    );
    expect(killed).toEqual([300]);
    expect(r).toEqual({
      ok: true,
      notes: [
        "stopped 1 process(es) the crashed run left running",
        "maybe left by the crashed run, not stopped: 301 (bash -c something)",
      ],
    });
  });

  it("refuses when the builder won't stop, has no readable start time, or nothing can be read", async () => {
    const stuck = await takeOver([mark], [builder], { unkillable: true });
    expect(JSON.stringify(stuck.r)).toContain("left pid 200 running");
    const unsure = await takeOver(
      [mark],
      [{ ...builder, startedAt: undefined }],
    );
    expect(JSON.stringify(unsure.r)).toContain("left pid 200 running");
    expect(unsure.killed).toEqual([]);
    const blind = await takeOver([mark], []);
    expect(JSON.stringify(blind.r)).toContain("can't be read");
  });
});

describe("a crashed run's record (real processes)", () => {
  it("names the running builder while it runs, and the next run stops it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rachetari-procs-"));
    const store = createFileStore();
    const runner = spawn(process.execPath, ["-e", ""]);
    const gone = { pid: runner.pid!, at: Date.now() };
    await new Promise((r) => runner.once("exit", r));

    const now = () => Date.now();
    const run = trackRunProcs({ store, now }, dir, gone);
    await run.start();
    const saved = async () =>
      parseRunProcs(await store.readText(runProcsPath(dir)));
    const ended = run.record(createProcessRunner()).run({
      bin: process.execPath,
      args: ["-e", "setInterval(() => {}, 1000)"],
      cwd: dir,
      timeoutMs: 60_000,
    });
    try {
      await expect
        .poll(async () => (await saved())?.children.length, { timeout: 10_000 })
        .toBe(1);
      const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
      const r = await stopEarlierRun(
        {
          store,
          procs: createProcessTable(createProcessRunner()),
          wait,
          self: process.pid,
        },
        dir,
      );
      // Two on Windows, where a console program comes with its own conhost.exe.
      expect(r).toEqual({
        ok: true,
        notes: [
          expect.stringMatching(
            /^stopped [12] process\(es\) the crashed run left running$/,
          ),
        ],
      });
      expect((await ended).code).not.toBe(0);
      await expect
        .poll(async () => (await saved())?.children, { timeout: 10_000 })
        .toEqual([]);
      await run.end();
      expect(await saved()).toEqual({ v: 1, children: [] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
