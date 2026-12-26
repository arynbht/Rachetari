import type { GitRunner } from "../preflight/types.js";
import { held } from "./hold-class.js";
import type { Outcome } from "./types.js";

/** Commits what the builder left uncommitted; returns why it couldn't, or undefined. */
export const commitLeftovers = async (
  git: GitRunner,
  cwd: string,
  msg: string,
): Promise<Outcome | undefined> => {
  const s = await git.run(["status", "--porcelain"], cwd);
  if (s.stdout.trim() === "") return undefined;
  for (const args of [
    ["add", "-A"],
    ["commit", "-m", msg],
  ]) {
    const r = await git.run(args, cwd);
    if (r.code !== 0)
      return held(
        "builder-failed",
        `git ${args[0]} of the builder's leftovers failed${r.timedOut ? " (timed out)" : ""}: ${r.stderr.trim().slice(0, 300)}`,
      );
  }
  return undefined;
};
