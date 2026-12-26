import { type ChildProcess, spawn } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

import { isPrivateHost } from "./hosts.js";

export interface RunningApp {
  stop(): void;
}

const DEFAULT_WAIT_SECONDS = 90;
const TAIL = 600;

async function answers(url: URL): Promise<boolean> {
  try {
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    });
    await res.body?.cancel();
    return res.status < 500;
  } catch {
    return false;
  }
}

/** The command starts others (npm, then the server): end all of them. */
function killAll(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], {
      windowsHide: true,
      stdio: "ignore",
    });
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill();
  }
}

/**
 * Starts the project's app and waits until it answers. Leaves one that already runs alone,
 * and never starts anything for an address elsewhere.
 */
export async function startApp(
  project: string,
  start: { command: string; ready?: string; waitSeconds?: number } | undefined,
  base: URL,
): Promise<RunningApp> {
  const nothing = { stop: () => undefined };
  const ready = new URL(start?.ready ?? "/", base);
  if (!start || !isPrivateHost(base.hostname) || (await answers(ready)))
    return nothing;
  let output = "";
  const child = spawn(start.command, {
    cwd: project,
    shell: true,
    windowsHide: true,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const keep = (d: Buffer) => (output = (output + String(d)).slice(-TAIL));
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  const interrupted = () => {
    killAll(child);
    process.exit(130);
  };
  process.once("SIGINT", interrupted);
  const stop = () => {
    process.removeListener("SIGINT", interrupted);
    killAll(child);
  };
  const seconds = start.waitSeconds ?? DEFAULT_WAIT_SECONDS;
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until && child.exitCode === null) {
    if (await answers(ready)) return { stop };
    await wait(300);
  }
  const ended = child.exitCode !== null;
  stop();
  throw new Error(
    `"${start.command}" ${ended ? "ended" : `did not answer at ${ready.href} within ${seconds} seconds`}. Its last words:\n${output.trim()}`,
  );
}
