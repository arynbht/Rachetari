import { execFile } from "node:child_process";

import type { GitResult, GitRunner } from "./types.js";

/** A git call that has not answered in this long is killed and reported as timed out. */
export const GIT_TIMEOUT_MS = 15_000;

/** Stops git and its credential manager from waiting for a person. */
export const GIT_ENV = {
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
} as const;

export interface GitRunnerOptions {
  /** The program to run; default `git`. Tests point it at node. */
  bin?: string;
  timeoutMs?: number;
  env?: Readonly<Record<string, string | undefined>>;
}

/** The real runner: a timeout, no prompts, and no console window on Windows. */
export function createGitRunner(options: GitRunnerOptions = {}): GitRunner {
  const bin = options.bin ?? "git";
  const timeout = options.timeoutMs ?? GIT_TIMEOUT_MS;
  return {
    run(args, cwd) {
      return new Promise<GitResult>((resolve) => {
        execFile(
          bin,
          args,
          {
            cwd,
            timeout,
            windowsHide: true,
            maxBuffer: 8 * 1024 * 1024,
            env: { ...(options.env ?? process.env), ...GIT_ENV },
          },
          (error, stdout, stderr) => {
            const failure = error as
              (NodeJS.ErrnoException & { killed?: boolean }) | null;
            const code = failure
              ? typeof failure.code === "number"
                ? failure.code
                : 1
              : 0;
            resolve({
              code,
              stdout: String(stdout),
              stderr: failure && !stderr ? failure.message : String(stderr),
              timedOut: failure?.killed === true,
            });
          },
        );
      });
    },
  };
}
