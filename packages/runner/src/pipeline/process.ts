import { spawn } from "node:child_process";

import type { ProcessResult, ProcessRunner } from "./types.js";

/** The real runner: stdin input, a timeout that kills the child, no console window. */
export function createProcessRunner(): ProcessRunner {
  return {
    run(spec) {
      return new Promise<ProcessResult>((resolve) => {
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
        const child = spawn(spec.bin, spec.args, {
          cwd: spec.cwd,
          env: spec.env,
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
        });
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill();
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
