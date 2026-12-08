import { assertNotProtected } from "./worktree.js";
import type { PrOpener, ProcessRunner } from "./types.js";

/** `gh pr create` is killed after this long. */
export const GH_TIMEOUT_MS = 60_000;

/**
 * The real PR opener (refit 4.10): `gh pr create --base <base> --head <branch>`.
 * The PR is opened READY for review (CI runs only on ready PRs, and the runner can never mark one ready). It only ever creates. It never merges a PR and never marks one ready: those commands
 * are built nowhere in the runner, and are in the agents' deny list. A base of main or
 * staging is refused before any process starts. `GIT_TERMINAL_PROMPT=0` and the timeout
 * keep it from waiting for a person. The PR url is the last url gh prints.
 */
export function createGhPrOpener(
  proc: ProcessRunner,
  env: Readonly<Record<string, string | undefined>>,
): PrOpener {
  return {
    async open({ cwd, branch, base, title, body }) {
      try {
        assertNotProtected(base);
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
      const childEnv: Record<string, string> = {};
      for (const [k, v] of Object.entries(env))
        if (v !== undefined) childEnv[k] = v;
      childEnv.GIT_TERMINAL_PROMPT = "0";
      const r = await proc.run({
        bin: "gh",
        args: [
          "pr",
          "create",
          "--base",
          base,
          "--head",
          branch,
          "--title",
          title,
          "--body",
          body,
        ],
        cwd,
        env: childEnv,
        timeoutMs: GH_TIMEOUT_MS,
      });
      if (r.timedOut)
        return { ok: false, error: "gh pr create timed out after 60 s" };
      if (r.code !== 0)
        return {
          ok: false,
          error: `gh pr create failed: ${(r.stderr || r.stdout).trim().slice(0, 300)}`,
        };
      const url = r.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^https?:\/\//.test(l))
        .pop();
      return url
        ? { ok: true, url }
        : { ok: false, error: "gh pr create printed no url" };
    },
  };
}
