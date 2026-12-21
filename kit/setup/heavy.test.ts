import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { parse, vitestEnv } from "./heavy.mjs";
import {
  HELD_ENV,
  acquire,
  lockPath,
  readLock,
  release,
  runLocked,
  tryAcquire,
} from "./lock.mjs";

const script = fileURLToPath(new URL("./heavy.mjs", import.meta.url));
const node = JSON.stringify(process.execPath);

let home: string;
const saved = { home: process.env.RACHETARI_HOME, held: process.env[HELD_ENV] };
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rachetari-home-"));
  process.env.RACHETARI_HOME = home;
  delete process.env[HELD_ENV];
});
afterEach(() => {
  for (const [name, value] of [
    ["RACHETARI_HOME", saved.home],
    [HELD_ENV, saved.held],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(home, { recursive: true, force: true });
});

/** A pid that has exited. */
const deadPid = (): number => spawnSync(process.execPath, ["-e", ""]).pid!;
const writeLock = (holder: object) =>
  writeFileSync(lockPath(), JSON.stringify(holder));

describe("the heavy lock", () => {
  it("is one file in RACHETARI_HOME that one holder takes at a time", () => {
    const first = tryAcquire("pnpm test");
    expect(first.ok).toBe(true);
    expect(lockPath()).toBe(join(home, "heavy.lock"));
    expect(readLock()).toMatchObject({ pid: process.pid, command: "pnpm test" });

    const second = tryAcquire("pnpm build");
    expect(second).toMatchObject({ ok: false, holder: { command: "pnpm test" } });

    release(first.lock!);
    expect(existsSync(lockPath())).toBe(false);
    expect(tryAcquire("pnpm build").ok).toBe(true);
  });

  it("is taken over when its process is gone", () => {
    writeLock({ pid: deadPid(), host: hostname(), command: "old", started: "x" });
    const taken = tryAcquire("pnpm test");
    expect(taken.ok).toBe(true);
    expect(readLock()).toMatchObject({ pid: process.pid });
  });

  it("is kept when it belongs to another host", () => {
    writeLock({ pid: deadPid(), host: `${hostname()}-other`, command: "far", started: "x" });
    expect(tryAcquire("pnpm test").ok).toBe(false);
  });

  it("is only released by the holder that took it", () => {
    const mine = tryAcquire("pnpm test");
    writeLock({ pid: process.pid, host: hostname(), command: "other", started: "later" });
    release(mine.lock!);
    expect(readLock()).toMatchObject({ command: "other" });
  });

  it("waits until the holder lets go, telling once who holds it", async () => {
    const held = tryAcquire("pnpm test");
    const told: unknown[] = [];
    setTimeout(() => release(held.lock!), 150);
    const result = await acquire("pnpm build", {
      waitMs: 5000,
      pollMs: 20,
      onWait: (h: unknown) => told.push(h),
    });
    expect(result.ok).toBe(true);
    expect(told).toHaveLength(1);
  });

  it("gives up after waitMs", async () => {
    tryAcquire("pnpm test");
    const result = await acquire("pnpm build", { waitMs: 60, pollMs: 20 });
    expect(result).toMatchObject({ ok: false, holder: { command: "pnpm test" } });
  });
});

describe("runLocked", () => {
  it("runs the command with the lock held, then releases it", async () => {
    const check = `${node} -e "process.exit(require('fs').existsSync(process.env.${HELD_ENV}) ? 7 : 1)"`;
    expect(await runLocked(check)).toEqual({ code: 7 });
    expect(existsSync(lockPath())).toBe(false);
  });

  it("returns the holder, running nothing, when the lock isn't free", async () => {
    tryAcquire("pnpm test");
    const result = await runLocked(`${node} -e "process.exit(9)"`);
    expect(result).toMatchObject({ code: null, holder: { command: "pnpm test" } });
  });

  it("runs at once inside a command that already holds it", async () => {
    tryAcquire("pnpm test");
    process.env[HELD_ENV] = lockPath();
    expect(await runLocked(`${node} -e "process.exit(5)"`)).toEqual({ code: 5 });
  });
});

describe("heavy.mjs", () => {
  it("caps Vitest's workers from machine.json, minimums at 1", () => {
    expect(vitestEnv({ vitest: { maxWorkers: 3 } }, {})).toEqual({
      VITEST_MAX_THREADS: "3",
      VITEST_MAX_FORKS: "3",
      VITEST_MIN_THREADS: "1",
      VITEST_MIN_FORKS: "1",
    });
  });

  it("leaves Vitest alone without a usable machine.json, or when its vars are set", () => {
    expect(vitestEnv(undefined, {})).toEqual({});
    expect(vitestEnv({ vitest: { maxWorkers: 0 } }, {})).toEqual({});
    expect(vitestEnv({ vitest: { maxWorkers: 3 } }, { VITEST_MAX_THREADS: "8" })).toEqual({});
  });

  it("parses --wait and the command after --", () => {
    expect(parse(["--wait", "0", "--", "pnpm", "test", "a b"])).toEqual({
      waitMs: 0,
      command: 'pnpm test "a b"',
    });
    expect(parse(["--", "pnpm", "test"]).waitMs).toBe(30 * 60_000);
    expect(parse(["pnpm", "test"]).error).toContain("usage");
    expect(parse(["--fast", "--", "x"]).error).toContain("--fast");
  });

  it("runs a command with the cap and exits with its code, or 3 when the lock is held", () => {
    writeFileSync(join(home, "machine.json"), JSON.stringify({ version: 1, vitest: { maxWorkers: 2 } }));
    const env = { ...process.env, RACHETARI_HOME: home };
    const child = `process.exit(Number(process.env.VITEST_MAX_THREADS) + 10)`;
    const cli = spawnSync(process.execPath, [script, "--", process.execPath, "-e", child], { encoding: "utf8", env });
    expect(cli.status).toBe(12);

    tryAcquire("pnpm test");
    const busy = spawnSync(process.execPath, [script, "--wait", "0", "--", process.execPath, "-e", ""], { encoding: "utf8", env });
    expect(busy.status).toBe(3);
    expect(busy.stderr).toContain("pnpm test");
  });
});
