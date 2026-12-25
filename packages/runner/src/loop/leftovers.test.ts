import { spawn } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createProcessRunner } from "../pipeline/process.js";
import {
  createProcessTable,
  findLeftovers,
  parseLsof,
  parsePs,
  parseSs,
  sweepLeftovers,
} from "./leftovers.js";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe("findLeftovers", () => {
  const now = [
    { pid: 1, ppid: 0, cmd: "init" },
    { pid: 10, ppid: 1, cmd: "node owner.js" },
    { pid: 41, ppid: 40, cmd: "sh -c npm run dev" },
    { pid: 42, ppid: 41, cmd: "node vite.js" },
    { pid: 50, ppid: 1, cmd: "node C:\\r\\app.wt\\c1\\node_modules\\x.js" },
    { pid: 60, ppid: 1, cmd: "node somewhere-else.js" },
  ];
  it("picks only new processes under a spawned root or the card's worktree", () => {
    const found = findLeftovers({
      before: new Set([1, 10]),
      now,
      listeners: [{ pid: 42, port: 5173 }],
      roots: new Set([40]),
      worktree: "C:/r/app.wt/c1",
      self: 999,
    });
    expect(found.map((f) => f.pid)).toEqual([41, 42, 50]);
    expect(found.find((f) => f.pid === 42)?.ports).toEqual([5173]);
  });
  it("never picks a process that was there before the card", () => {
    const found = findLeftovers({
      before: new Set(now.map((p) => p.pid)),
      now,
      listeners: [],
      roots: new Set([40]),
      worktree: "C:/r/app.wt/c1",
      self: 999,
    });
    expect(found).toEqual([]);
  });
  it("never picks a child of the owner's app whose dead launcher's pid the card reused", () => {
    // Seen on Windows: the launcher (40) exited long ago, the runner then spawned a process
    // that got pid 40, and the app started a helper while the card ran.
    const app = { pid: 30, ppid: 40, cmd: "claude.exe" };
    const helper = { pid: 31, ppid: 30, cmd: "claude.exe --type=utility" };
    const found = findLeftovers({
      before: new Set([1, 10, 30]),
      now: [...now, app, helper],
      listeners: [],
      roots: new Set([40]),
      worktree: "C:/r/app.wt/c1",
      self: 999,
    });
    expect(found.map((f) => f.pid)).toEqual([41, 42, 50]);
  });
  it("leaves a reused pid alone: the recorded command must match", async () => {
    const killed: number[] = [];
    const r = await sweepLeftovers(
      {
        processes: () =>
          Promise.resolve([{ pid: 42, ppid: 1, cmd: "someone else" }]),
        listeners: () => Promise.resolve([]),
        killTree: (pid) => {
          killed.push(pid);
          return Promise.resolve();
        },
      },
      [{ pid: 42, ports: [5173], cmd: "node vite.js" }],
      () => Promise.resolve(),
    );
    expect(killed).toEqual([]);
    expect(r).toEqual({ killed: 0, stillRunning: [], busyPorts: [] });
  });
});

describe("createProcessTable (real processes)", () => {
  it("finds a server left running from a worktree, kills it by pid and frees its port", async () => {
    const wt = await mkdtemp(join(tmpdir(), "rachetari-wt-"));
    const server = join(wt, "dev-server.cjs");
    await writeFile(
      server,
      `require("node:net").createServer().listen(0, "127.0.0.1", function () {
          process.stdout.write(String(this.address().port));
        });`,
    );
    const table = createProcessTable(createProcessRunner());
    const before = new Set((await table.processes()).map((p) => p.pid));
    // "→" in its command line: the code page once turned it into 0x1A and broke the JSON.
    const spawnedAt = Date.now();
    const child = spawn(process.execPath, [server, "--label=→"], {
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    const port = await new Promise<number>((resolve) =>
      child.stdout.once("data", (d: Buffer) => resolve(Number(String(d)))),
    );
    child.unref();
    try {
      const now = await table.processes();
      // The start time a later run knows its processes by (F45).
      const startedAt = now.find((p) => p.pid === child.pid)?.startedAt ?? 0;
      expect(Math.abs(startedAt - spawnedAt)).toBeLessThan(5_000);
      const found = findLeftovers({
        before,
        now,
        listeners: await table.listeners(),
        roots: new Set(),
        worktree: wt,
        self: process.pid,
      });
      expect(found.map((f) => f.pid)).toEqual([child.pid]);
      expect(found[0]?.ports).toEqual([port]);
      const r = await sweepLeftovers(table, found, wait);
      expect(r).toEqual({ killed: 1, stillRunning: [], busyPorts: [] });
      // The port is really free: something else can listen on it now.
      await new Promise<void>((resolve, reject) => {
        const s = createServer()
          .once("error", reject)
          .listen(port, "127.0.0.1", () => s.close(() => resolve()));
      });
    } finally {
      try {
        if (child.pid) process.kill(child.pid);
      } catch {
        // already gone
      }
    }
  }, 60_000);
});

describe("ps parsing", () => {
  it("reads pid, parent, start time and the whole command line", () => {
    expect(
      parsePs(
        "    7     1 Fri Dec  4 03:26:20 2026 node a.js  --x 1\n   12     7 not a date at all, nosir sh\n\n",
      ),
    ).toEqual([
      {
        pid: 7,
        ppid: 1,
        cmd: "node a.js  --x 1",
        startedAt: Date.UTC(2026, 11, 4, 3, 26, 20),
      },
      { pid: 12, ppid: 7, cmd: "sh", startedAt: undefined },
    ]);
  });
});

describe("listener parsing", () => {
  it("reads ss lines", () => {
    expect(
      parseSs(
        'LISTEN 0 511 127.0.0.1:5173 0.0.0.0:* users:(("node",pid=4242,fd=21))\n',
      ),
    ).toEqual([{ pid: 4242, port: 5173 }]);
  });

  it("reads lsof -F pn output, IPv4 and IPv6, once per pid and port", () => {
    expect(
      parseLsof("p372\nn127.0.0.1:44715\np482\nn*:5173\nn[::1]:5173\n"),
    ).toEqual([
      { pid: 372, port: 44715 },
      { pid: 482, port: 5173 },
    ]);
  });
});
