import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import type { ProcessResult, ProcessRunner } from "./types.js";

/*
 * Windows and .cmd/.bat tools. Node (CVE-2024-27980 fix) refuses to spawn a .cmd or .bat
 * without a shell (EINVAL), and pnpm, npm and npx are .cmd files there. `git.exe`,
 * `gh.exe` and `claude.exe` are real executables and spawn directly. For a script we
 * either run node on the tool's JS entry (npm, no shell), or go through
 * `cmd.exe /d /s /c` with every argument checked against a strict allowlist first.
 */

/** What to really spawn. `verbatim` means Windows must not re-quote the arguments. */
export interface SpawnPlan {
  bin: string;
  args: string[];
  verbatim: boolean;
}

export const isCmdScript = (bin: string): boolean => /\.(cmd|bat)$/i.test(bin);

// Characters cmd.exe treats as syntax even inside a quoted command line.
const FORBIDDEN = /[&|<>^"%!`\r\n\0]/;

/** Throws a clear error naming the offending argument. Never builds from untrusted text. */
export function assertSafeCmdArg(arg: string, what = "argument"): void {
  const m = FORBIDDEN.exec(arg);
  if (m) {
    const shown = JSON.stringify(m[0]);
    throw new Error(
      `refusing to run a .cmd tool through cmd.exe: ${what} ${JSON.stringify(arg)} contains ${shown}`,
    );
  }
}

const quote = (s: string): string => `"${s}"`;

/** The cmd.exe plan: `cmd.exe /d /s /c "<quoted bin> <args>"`. */
export function cmdExePlan(bin: string, args: string[]): SpawnPlan {
  assertSafeCmdArg(bin, "program");
  args.forEach((a) => assertSafeCmdArg(a));
  const line = [
    quote(bin),
    ...args.map((a) => (/[\s()]|^$/.test(a) ? quote(a) : a)),
  ].join(" ");
  return {
    bin: "cmd.exe",
    args: ["/d", "/s", "/c", quote(line)],
    verbatim: true,
  };
}

/** Pure: how to spawn `bin args`. Non-Windows and real executables pass through unchanged. */
export function planSpawn(
  bin: string,
  args: string[],
  platform: string,
  execPath: string,
  exists: (p: string) => boolean,
): SpawnPlan {
  if (platform !== "win32" || !isCmdScript(bin)) {
    return { bin, args, verbatim: false };
  }
  const name = basename(bin.split(String.fromCharCode(92)).join("/"))
    .replace(/[.](cmd|bat)$/i, "")
    .toLowerCase();
  if (name === "npm") {
    const entry = join(
      dirname(execPath),
      "node_modules",
      "npm",
      "bin",
      "npm-cli.js",
    );
    if (exists(entry))
      return { bin: execPath, args: [entry, ...args], verbatim: false };
  }
  return cmdExePlan(bin, args);
}

function killTree(pid: number | undefined, kill: () => void): void {
  if (process.platform === "win32" && pid !== undefined) {
    try {
      spawn("taskkill", ["/T", "/F", "/PID", String(pid)], {
        windowsHide: true,
        stdio: "ignore",
      }).on("error", kill);
      return;
    } catch {
      // fall through to a plain kill
    }
  }
  kill();
}

/** The real runner: stdin input, a timeout that kills the child (tree on Windows), no console window. */
export function createProcessRunner(): ProcessRunner {
  return {
    run(spec) {
      return new Promise<ProcessResult>((resolve) => {
        let plan: SpawnPlan;
        try {
          plan = planSpawn(
            spec.bin,
            spec.args,
            process.platform,
            process.execPath,
            existsSync,
          );
        } catch (e) {
          resolve({
            code: 1,
            stdout: "",
            stderr: (e as Error).message,
            timedOut: false,
          });
          return;
        }
        let stdout = "";
        let stderr = "";
        let timedOut = false;
        let done = false;
        const finish = (code: number) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve({ code, stdout, stderr, timedOut });
        };
        const child = spawn(plan.bin, plan.args, {
          cwd: spec.cwd,
          env: spec.env,
          windowsHide: true,
          windowsVerbatimArguments: plan.verbatim,
          stdio: ["pipe", "pipe", "pipe"],
        });
        if (child.pid !== undefined) spec.onSpawn?.(child.pid);
        const timer = setTimeout(() => {
          timedOut = true;
          killTree(child.pid, () => child.kill());
        }, spec.timeoutMs);
        child.stdout.on("data", (d: Buffer) => (stdout += String(d)));
        child.stderr.on("data", (d: Buffer) => (stderr += String(d)));
        child.on("error", (e) => {
          stderr += e.message;
          finish(1);
        });
        child.on("close", (code) => finish(code ?? 1));
        child.stdin.on("error", () => undefined);
        child.stdin.end(spec.input ?? "");
      });
    },
  };
}
