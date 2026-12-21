import { join, resolve } from "node:path";

import type { GitRunner } from "../preflight/types.js";

/**
 * The file operations the dependency link needs. All are optional on `PipelineDeps.fs`:
 * a deps set without them links nothing and says so.
 */
export interface LinkFs {
  /** True when something (a folder, a file, a link, even a dangling one) is at `path`. */
  exists(path: string): Promise<boolean>;
  symlink(
    target: string,
    path: string,
    type: "dir" | "junction",
  ): Promise<void>;
  /** True when `path` is itself a symlink or junction (lstat, never followed). */
  isLink(path: string): Promise<boolean>;
  /** Removes the link itself, never what it points to. */
  unlink(path: string): Promise<void>;
  /** Appends text to a file, creating it. */
  appendText(path: string, text: string): Promise<void>;
}

export type LinkResult =
  | { status: "linked" }
  /** The environment cannot link at all (a deps set without the methods): nothing to report. */
  | { status: "unsupported" }
  | { status: "none"; detail: string }
  | { status: "failed"; detail: string };

const DEPS = "node_modules";

/**
 * Makes the main checkout's `node_modules` visible in a card worktree, so the runner's own
 * checks find `tsc`, `vitest` and the rest. A junction on Windows (needs no admin), a plain
 * directory symlink elsewhere. Never installs anything. A failure is reported, not thrown.
 */
export async function linkDependencies(
  fs: Partial<LinkFs>,
  repoPath: string,
  worktree: string,
  platform: string,
): Promise<LinkResult> {
  if (!fs.exists || !fs.symlink) return { status: "unsupported" };
  try {
    const target = join(repoPath, DEPS);
    const path = join(worktree, DEPS);
    if (!(await fs.exists(target)))
      return { status: "none", detail: `${target} does not exist` };
    if (await fs.exists(path))
      return { status: "none", detail: `${path} already exists` };
    await fs.symlink(target, path, platform === "win32" ? "junction" : "dir");
    return { status: "linked" };
  } catch (e) {
    return { status: "failed", detail: (e as Error).message };
  }
}

/**
 * Removes the worktree's `node_modules` only when it is a link, and only the link itself,
 * so a later `git worktree remove` has no junction to follow into the main checkout.
 * A real folder is left alone. Returns true when a link was removed.
 */
export async function unlinkDependencies(
  fs: Partial<LinkFs> | undefined,
  worktree: string,
): Promise<boolean> {
  if (!fs?.isLink || !fs.unlink) return false;
  const path = join(worktree, DEPS);
  try {
    if (!(await fs.isLink(path))) return false;
    await fs.unlink(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Keeps the worktree's `node_modules` link out of git. `.gitignore`'s usual
 * `node_modules/` matches only a directory, and a symlink is a file to git, so a
 * `git add -A` (the builder's or the runner's) would commit the link and every card
 * would be held for scope. Adds `/node_modules` to the repo's `info/exclude`, which
 * every worktree shares, once.
 */
export async function excludeLinkedDeps(
  fs: Partial<LinkFs> & { readText(path: string): Promise<string> },
  git: GitRunner,
  worktree: string,
): Promise<boolean> {
  if (!fs.appendText) return false;
  const r = await git.run(
    ["rev-parse", "--git-path", "info/exclude"],
    worktree,
  );
  if (r.code !== 0 || !r.stdout.trim()) return false;
  const file = resolve(worktree, r.stdout.trim());
  const text = await fs.readText(file).catch(() => "");
  if (text.split(/\r?\n/).includes(`/${DEPS}`)) return false;
  const gap = text && !text.endsWith("\n") ? "\n" : "";
  await fs.appendText(file, `${gap}/${DEPS}\n`);
  return true;
}
