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
  /** Names (not paths) in a folder; empty when it does not exist. Without it, only the root is linked. */
  listDir(path: string): Promise<string[]>;
}

export type LinkResult =
  /**
   * `packages`: the workspace folders (repo-relative) whose `node_modules` was linked too;
   * `detail`: the package links that failed, when some did.
   */
  | { status: "linked"; packages?: string[]; detail?: string }
  /** The environment cannot link at all (a deps set without the methods): nothing to report. */
  | { status: "unsupported" }
  | { status: "none"; detail: string }
  | { status: "failed"; detail: string };

const DEPS = "node_modules";

/**
 * Folders one or two levels below `root` (`apps`, `packages/web`), repo-relative with `/`,
 * where a workspace package can keep its own `node_modules`. Skips dot folders and
 * `node_modules` itself, so a linked `node_modules` is never walked. Empty without
 * `listDir`; an entry that is not a folder lists as empty.
 */
async function packageFolders(
  fs: Partial<LinkFs>,
  root: string,
): Promise<string[]> {
  const list = fs.listDir;
  if (!list) return [];
  const names = async (dir: string): Promise<string[]> =>
    (await list(dir).catch(() => [] as string[])).filter(
      (n) => n !== DEPS && !n.startsWith("."),
    );
  const out: string[] = [];
  for (const a of await names(root)) {
    out.push(a);
    for (const b of await names(join(root, a))) out.push(`${a}/${b}`);
  }
  return out;
}

/** Why there is nothing to link; empty for a project that has no dependencies at all. */
const whyMissing = async (exists: LinkFs["exists"], repoPath: string) =>
  (await exists(join(repoPath, "package.json")))
    ? `${join(repoPath, DEPS)} does not exist`
    : "";

/**
 * Makes the main checkout's `node_modules` visible in a card worktree, so the runner's own
 * checks find `tsc`, `vitest` and the rest. In a workspace (pnpm, npm, yarn) each package
 * folder one or two levels down with its own `node_modules` (`packages/*`, `apps/*`) is
 * linked to the same place in the worktree too, when the worktree has that folder. A
 * junction on Windows (needs no admin), a plain directory symlink elsewhere. Never
 * installs anything. A failure is reported, not thrown.
 */
export async function linkDependencies(
  fs: Partial<LinkFs>,
  repoPath: string,
  worktree: string,
  platform: string,
): Promise<LinkResult> {
  const { exists, symlink } = fs;
  if (!exists || !symlink) return { status: "unsupported" };
  const type = platform === "win32" ? "junction" : "dir";
  try {
    let rootLinked = false;
    let why = "";
    const target = join(repoPath, DEPS);
    const path = join(worktree, DEPS);
    if (!(await exists(target))) why = await whyMissing(exists, repoPath);
    else if (await exists(path)) why = `${path} already exists`;
    else {
      await symlink(target, path, type);
      rootLinked = true;
    }
    const packages: string[] = [];
    const failed: string[] = [];
    for (const rel of await packageFolders(fs, repoPath)) {
      const from = join(repoPath, rel, DEPS);
      const to = join(worktree, rel, DEPS);
      if (!(await exists(from)) || !(await exists(join(worktree, rel))))
        continue;
      if (await exists(to)) continue;
      try {
        await symlink(from, to, type);
        packages.push(rel);
      } catch (e) {
        failed.push(`${rel}: ${(e as Error).message}`);
      }
    }
    const detail = failed.length > 0 ? failed.join("; ") : undefined;
    if (!rootLinked && packages.length === 0)
      return { status: detail ? "failed" : "none", detail: detail ?? why };
    return {
      status: "linked",
      ...(packages.length > 0 ? { packages } : {}),
      ...(detail ? { detail } : {}),
    };
  } catch (e) {
    return { status: "failed", detail: (e as Error).message };
  }
}

/** The note a run shows for a link result, or undefined when there is nothing to say. */
export function linkNote(link: LinkResult): string | undefined {
  if (link.status === "none" && link.detail === "") return undefined;
  if (link.status === "none" || link.status === "failed")
    return `dependencies not linked: ${link.detail}`;
  if (link.status === "linked" && link.detail)
    return `some package dependencies not linked: ${link.detail}`;
  return undefined;
}

/**
 * Removes the worktree's `node_modules` links (the root one and any workspace package's,
 * one or two levels down) only where each is a link, and only the link itself, so a later
 * `git worktree remove` has no junction to follow into the main checkout. A real folder
 * is left alone. Returns true when a link was removed.
 */
export async function unlinkDependencies(
  fs: Partial<LinkFs> | undefined,
  worktree: string,
): Promise<boolean> {
  if (!fs?.isLink || !fs.unlink) return false;
  const { isLink, unlink } = fs;
  let removed = false;
  const drop = async (path: string): Promise<void> => {
    try {
      if (!(await isLink(path))) return;
      await unlink(path);
      removed = true;
    } catch {
      // A link that can't be checked or removed is left; `worktree remove` then refuses.
    }
  };
  await drop(join(worktree, DEPS));
  for (const rel of await packageFolders(fs, worktree))
    await drop(join(worktree, rel, DEPS));
  return removed;
}

/**
 * Keeps the worktree's `node_modules` links out of git. `.gitignore`'s usual
 * `node_modules/` matches only a directory, and a symlink is a file to git, so a
 * `git add -A` (the builder's or the runner's) would commit the link and every card
 * would be held for scope. Adds `/node_modules` to the repo's `info/exclude`, which
 * every worktree shares, once; with `nested` (workspace packages were linked) also
 * `node_modules`, which matches at any depth.
 */
export async function excludeLinkedDeps(
  fs: Partial<LinkFs> & { readText(path: string): Promise<string> },
  git: GitRunner,
  worktree: string,
  nested = false,
): Promise<boolean> {
  if (!fs.appendText) return false;
  const r = await git.run(
    ["rev-parse", "--git-path", "info/exclude"],
    worktree,
  );
  if (r.code !== 0 || !r.stdout.trim()) return false;
  const file = resolve(worktree, r.stdout.trim());
  const text = await fs.readText(file).catch(() => "");
  const have = text.split(/\r?\n/);
  const want = [`/${DEPS}`, ...(nested ? [DEPS] : [])].filter(
    (l) => !have.includes(l),
  );
  if (want.length === 0) return false;
  const gap = text && !text.endsWith("\n") ? "\n" : "";
  await fs.appendText(file, `${gap}${want.join("\n")}\n`);
  return true;
}
