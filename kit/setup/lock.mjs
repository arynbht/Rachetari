// One lock file per machine for heavy commands: test runs, builds, a baseline's
// workload. Only one runs at a time across every session, worktree and builder
// (.claude/rules/test-runs.md). The lock is `~/.rachetari/heavy.lock`, created
// exclusively; one whose process is gone is stale and taken over. Two processes
// taking over the same stale lock in the same instant can both win: the lock
// keeps heavy work apart, it is not a mutex for data.
import { spawn } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Set in the environment of a command run under the lock, so a nested heavy run doesn't wait on its parent. */
export const HELD_ENV = "RACHETARI_HEAVY_LOCK";

// A lock file still empty after this long was left by a writer that died mid-write.
const UNREADABLE_GRACE_MS = 10_000;

export const rachetariHome = () =>
  process.env.RACHETARI_HOME || join(homedir(), ".rachetari");
export const lockPath = () => join(rachetariHome(), "heavy.lock");

export function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/** The lock's holder; undefined when there's no lock, null when it can't be read. */
export function readLock(file = lockPath()) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return error.code === "ENOENT" ? undefined : null;
  }
}

function isStale(holder, file) {
  if (holder === undefined) return true;
  if (holder === null) {
    try {
      return Date.now() - statSync(file).mtimeMs > UNREADABLE_GRACE_MS;
    } catch {
      return true;
    }
  }
  // A holder on another host (a shared home folder) can't be checked from here.
  return holder.host === hostname() && !isAlive(holder.pid);
}

function remove(file) {
  try {
    unlinkSync(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

/** Takes the lock if it's free or stale. Returns `{ ok, lock }` or `{ ok: false, holder }`. */
export function tryAcquire(command, file = lockPath()) {
  mkdirSync(dirname(file), { recursive: true });
  const lock = {
    pid: process.pid,
    host: hostname(),
    command,
    cwd: process.cwd(),
    started: new Date().toISOString(),
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, "wx");
      try {
        writeSync(fd, `${JSON.stringify(lock)}\n`);
      } finally {
        closeSync(fd);
      }
      return { ok: true, lock, file };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const holder = readLock(file);
    if (!isStale(holder, file)) return { ok: false, holder };
    remove(file);
  }
  return { ok: false, holder: readLock(file) };
}

/** Removes the lock, only while it's still the one `lock` took. */
export function release(lock, file = lockPath()) {
  const holder = readLock(file);
  if (holder?.pid === lock.pid && holder?.started === lock.started) remove(file);
}

/**
 * Waits up to `waitMs` for the lock. `onWait(holder)` is called once, the first
 * time it's taken.
 */
export async function acquire(command, { waitMs = 0, pollMs = 2000, onWait, file = lockPath() } = {}) {
  const deadline = Date.now() + waitMs;
  let told = false;
  for (;;) {
    const result = tryAcquire(command, file);
    if (result.ok || Date.now() >= deadline) return result;
    if (!told) onWait?.(result.holder);
    told = true;
    await sleep(Math.min(pollMs, Math.max(0, deadline - Date.now())));
  }
}

export const describeHolder = (holder) =>
  holder
    ? `pid ${holder.pid} since ${holder.started}: ${holder.command} (in ${holder.cwd})`
    : "a holder whose lock file can't be read yet";

function spawnShell(command, env, onSpawn) {
  return new Promise((done) => {
    const child = spawn(command, { shell: true, stdio: "inherit", env });
    onSpawn?.(child);
    child.on("error", (error) => {
      console.error(`could not start: ${error.message}`);
      done(127);
    });
    child.on("exit", (code, signal) => done(code ?? (signal ? 1 : 0)));
  });
}

/**
 * Runs a shell command under the lock and returns `{ code }`, or
 * `{ code: null, holder }` when the lock wasn't free within `waitMs`. A command
 * started under a lock already held by its parent (HELD_ENV set) runs at once.
 */
export async function runLocked(command, { waitMs = 0, env = {}, onWait, onSpawn, file = lockPath() } = {}) {
  const childEnv = { ...process.env, ...env };
  if (process.env[HELD_ENV]) return { code: await spawnShell(command, childEnv, onSpawn) };
  const result = await acquire(command, { waitMs, onWait, file });
  if (!result.ok) return { code: null, holder: result.holder };
  const drop = () => release(result.lock, file);
  process.once("exit", drop);
  try {
    return { code: await spawnShell(command, { ...childEnv, [HELD_ENV]: file }, onSpawn) };
  } finally {
    drop();
    process.off("exit", drop);
  }
}
