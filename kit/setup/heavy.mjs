#!/usr/bin/env node
// Runs a heavy command (a test run, a build) under this machine's heavy lock,
// so only one runs at a time across every session and worktree, and caps
// Vitest's workers at machine.json's `vitest.maxWorkers` (refit work package 3.6).
// Usage: node heavy.mjs [--wait <minutes>] -- <command...>
//   e.g. node heavy.mjs -- pnpm test
// Exit: the command's own code; 2 bad arguments; 3 the lock wasn't free in time.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { machinePath, readMachine } from "./baseline.mjs";
import { describeHolder, runLocked } from "./lock.mjs";

const VITEST_VARS = ["VITEST_MAX_THREADS", "VITEST_MAX_FORKS", "VITEST_MIN_THREADS", "VITEST_MIN_FORKS"];

/**
 * Vitest's worker cap from machine.json, as the environment Vitest reads. Empty
 * when there's no usable machine.json, or when any of these is already set.
 * The minimums go to 1 too: Vitest's default minimum is the core count, and a
 * minimum above the maximum is an error.
 */
export function vitestEnv(machine, env = process.env) {
  const max = machine?.vitest?.maxWorkers;
  if (!Number.isInteger(max) || max < 1) return {};
  if (VITEST_VARS.some((name) => env[name])) return {};
  return {
    VITEST_MAX_THREADS: String(max),
    VITEST_MAX_FORKS: String(max),
    VITEST_MIN_THREADS: "1",
    VITEST_MIN_FORKS: "1",
  };
}

const quote = (arg) => (/[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);

/** Splits `[--wait <min>] -- <command...>`. Returns `{ waitMs, command }` or `{ error }`. */
export function parse(argv) {
  const usage = "usage: node heavy.mjs [--wait <minutes>] -- <command...>";
  const dash = argv.indexOf("--");
  if (dash === -1) return { error: usage };
  const own = argv.slice(0, dash);
  const rest = argv.slice(dash + 1);
  let waitMs = 30 * 60_000;
  for (let i = 0; i < own.length; i++) {
    if (own[i] !== "--wait") return { error: `unknown option ${own[i]}` };
    const minutes = Number(own[++i]);
    if (!(minutes >= 0)) return { error: "--wait: minutes, 0 or more" };
    waitMs = minutes * 60_000;
  }
  if (!rest.length) return { error: usage };
  return { waitMs, command: rest.map(quote).join(" ") };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = parse(process.argv.slice(2));
  if (args.error) {
    console.error(args.error);
    process.exit(2);
  }
  const machine = readMachine();
  const env = vitestEnv(machine);
  if (machine === undefined)
    console.error(`no ${machinePath()}: Vitest keeps its own worker count (run baseline.mjs to measure this machine)`);
  const { code, holder } = await runLocked(args.command, {
    waitMs: args.waitMs,
    env,
    onWait: (h) => console.error(`waiting for the heavy lock: ${describeHolder(h)}`),
  });
  if (code === null) console.error(`heavy lock not free in time: ${describeHolder(holder)}`);
  process.exitCode = code ?? 3;
}
