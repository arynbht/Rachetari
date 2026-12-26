// What a repo's kit read depends on, told from file times alone, so an idle
// shell starts no git process. It stats files on each look instead of watching
// folders: fs.watch misses events, hears node_modules, and on Windows holds a
// folder open, so a worktree the runner is removing could fail to go.
import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

import { git } from "./git-run";

/** Where git keeps a checkout's own HEAD, and the refs its worktrees share. */
interface GitDirs {
  own: string;
  common: string;
}

const knownDirs = new Map<string, GitDirs>();

async function gitDirs(repo: string): Promise<GitDirs> {
  const known = knownDirs.get(repo);
  if (known) return known;
  const out = await git(repo, ["rev-parse", "--git-dir", "--git-common-dir"]);
  const [own = "", common = ""] = out.trim().split(/\r?\n/);
  const dirs = { own: resolve(repo, own), common: resolve(repo, common) };
  knownDirs.set(repo, dirs);
  return dirs;
}

/**
 * A file's size, time and inode. Git replaces a ref by renaming a new file over
 * it, so the inode tells two writes in the same clock tick apart.
 */
const fileMark = (path: string) =>
  stat(path).then(
    (s) => `${path} ${s.size}:${s.mtimeMs}:${s.ino}`,
    () => `${path} none`,
  );

/** The mark of every loose ref under `dir`. */
async function looseRefs(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const marks = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return looseRefs(path);
      return entry.name.endsWith(".lock") ? [] : fileMark(path);
    }),
  );
  return marks.flat().sort();
}

/**
 * Everything readKit's answer can depend on, cheaply: every ref and HEAD (all
 * the git reads), and the two working-tree reads (the checked-out CARD.md and
 * the floorplan map). Equal fingerprints mean an equal kit but for its `run`,
 * which every tick reads.
 */
export async function kitFingerprint(repo: string): Promise<string> {
  const { own, common } = await gitDirs(repo);
  const head = await fileMark(join(own, "HEAD"));
  if (head.endsWith(" none")) {
    knownDirs.delete(repo);
    throw new Error(`${own} is no longer a git folder`);
  }
  const files = await Promise.all([
    fileMark(join(common, "packed-refs")),
    // The reftable format keeps the refs, and HEAD's target, in these instead.
    fileMark(join(common, "reftable", "tables.list")),
    fileMark(join(own, "reftable", "tables.list")),
    fileMark(join(repo, "CARD.md")),
    fileMark(join(repo, "floorplan", "index.html")),
  ]);
  const refs = await looseRefs(join(common, "refs"));
  return [head, ...files, ...refs].join("\n");
}
