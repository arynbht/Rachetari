import type { GitRunner } from "../preflight/types.js";
import type { Outcome } from "./types.js";

/**
 * Merges the newest base into the card's worktree: `origin/<base>`, or the local branch
 * when origin can't be reached. With `ontoLocal` the card is about to be merged into the
 * local base, so what that has and origin lacks (a merge whose push failed) comes in too,
 * and the checks see the tree that will really exist. Returns the hold on a conflict.
 */
export async function mergeBaseIn(
  git: GitRunner,
  at: { cwd: string; base: string; ontoLocal: boolean },
): Promise<Outcome | undefined> {
  const { cwd, base } = at;
  const merge = async (target: string): Promise<Outcome | undefined> => {
    const merged = await git.run(["merge", "--no-edit", target], cwd);
    if (merged.code === 0) return undefined;
    await git.run(["merge", "--abort"], cwd);
    return {
      kind: "held",
      reason: "merge-conflict",
      detail: merged.stdout.trim().slice(0, 300),
    };
  };
  const fetched = await git.run(["fetch", "origin", base], cwd);
  const conflict = await merge(fetched.code === 0 ? `origin/${base}` : base);
  if (conflict || !at.ontoLocal) return conflict;
  const has = await git.run(["merge-base", "--is-ancestor", base, "HEAD"], cwd);
  return has.code === 0 ? undefined : merge(base);
}
