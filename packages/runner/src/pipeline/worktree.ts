import { basename, dirname, join, resolve } from "node:path";

import type { GitRunner } from "../preflight/types.js";

// Ported from kit/setup/worktrees.mjs (worktreeRoot, worktreePath): that file is plain
// JS outside packages/, so the runner copies the two functions rather than importing it.
// Keep them in step; worktrees.test.ts there is the reference for the rules.

/** The folder that holds a repo's worktrees: a sibling named `<repo>.wt`. */
export function worktreeRoot(repoDir: string): string {
  const repo = resolve(repoDir);
  return join(dirname(repo), `${basename(repo)}.wt`);
}

/** `<repo>.wt/<card-id>`. Throws on an id that isn't one plain folder name. */
export function worktreePath(repoDir: string, cardId: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(cardId) || cardId.includes("..")) {
    throw new Error(`not a usable card id: ${JSON.stringify(cardId)}`);
  }
  return join(worktreeRoot(repoDir), cardId);
}

export const PROTECTED_BRANCHES: readonly string[] = ["main", "staging"];

/**
 * The runner never pushes or merges into these (plan section 3, "Rulesets" fallback),
 * except the one the repo names as its integration branch (rachetari.json `integration`,
 * e.g. `main` in a trunk-based repo).
 */
export function assertNotProtected(branch: string, integration?: string): void {
  const name = branch.replace(/^refs\/heads\//, "");
  if (PROTECTED_BRANCHES.includes(name) && name !== integration)
    throw new Error(`refusing to touch protected branch ${branch}`);
}

export type WorktreeResult =
  { ok: true; path: string; branch: string } | { ok: false; error: string };

/** Creates the card's worktree and branch from `base` (default develop). */
export async function createWorktree(
  git: GitRunner,
  repoPath: string,
  cardId: string,
  base = "develop",
): Promise<WorktreeResult> {
  let path: string;
  try {
    path = worktreePath(repoPath, cardId);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const branch = `card/${cardId}`;
  const r = await git.run(
    ["worktree", "add", "-b", branch, path, base],
    repoPath,
  );
  if (r.code !== 0 || r.timedOut)
    return {
      ok: false,
      error: r.timedOut
        ? "git worktree add timed out"
        : r.stderr.trim().slice(0, 300),
    };
  return { ok: true, path, branch };
}
