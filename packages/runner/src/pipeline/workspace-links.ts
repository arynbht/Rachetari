import { isAbsolute, join, relative, sep } from "node:path";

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
  readText(path: string): Promise<string>;
  /** Where a path really is, with every link followed. */
  realPath(path: string): Promise<string>;
  makeDir(path: string): Promise<void>;
  copyDir(from: string, to: string): Promise<void>;
  /** Removes a folder and what is in it, never following a link. */
  removeDir(path: string): Promise<void>;
}

const DEPS = "node_modules";
/** Says a real `node_modules` folder was made here, so clean-up may take it away. */
const MARK = ".rachetari-links";

type Fs = Pick<LinkFs, "exists" | "symlink"> & Partial<LinkFs>;

/** One entry of a `node_modules` folder and, for a package of this repo, its folder. */
interface Entry {
  name: string;
  /** Repo-relative. */
  own?: string;
}

/** The entries of `folder`, `@scope/name` as one, with this repo's own packages marked. */
async function entriesOf(
  fs: Fs,
  repoPath: string,
  folder: string,
): Promise<Entry[]> {
  const { listDir, isLink, realPath } = fs;
  if (!listDir || !isLink || !realPath) return [];
  const root = await realPath(repoPath);
  const read = async (name: string): Promise<Entry> => {
    const path = join(folder, name);
    if (!(await isLink(path))) return { name };
    const at = relative(root, await realPath(path).catch(() => root));
    const own =
      at !== "" &&
      !isAbsolute(at) &&
      !at.split(sep).some((p) => p === ".." || p === DEPS);
    return own ? { name, own: at } : { name };
  };
  const out: Entry[] = [];
  for (const name of await listDir(folder)) {
    if (name === MARK) continue;
    if (!name.startsWith("@")) {
      out.push(await read(name));
      continue;
    }
    const scoped: Entry[] = [];
    for (const n of await listDir(join(folder, name)))
      scoped.push(await read(`${name}/${n}`));
    out.push(...(scoped.some((e) => e.own) ? scoped : [{ name }]));
  }
  return out;
}

/** The top folders a package.json's entry points name: `dist` of `./dist/index.js`. */
export function entryFolders(packageJson: string): string[] {
  const found = new Set<string>();
  const read = (v: unknown): void => {
    if (typeof v === "string") {
      const top = /^(?:\.\/)?([\w-][\w.-]*)\/./.exec(v)?.[1];
      if (top) found.add(top);
    } else if (v && typeof v === "object") Object.values(v).forEach(read);
  };
  try {
    const p = JSON.parse(packageJson) as Record<string, unknown>;
    for (const key of ["main", "module", "types", "typings", "exports", "bin"])
      read(p[key]);
  } catch {
    return [];
  }
  return [...found];
}

/**
 * Brings the built folders a package is imported through (`dist`) to the worktree when git
 * leaves them out, so its users still find them before the card's checks build it again.
 * False when that can't be done: the package is then better taken from the main checkout.
 */
async function bringBuilt(fs: Fs, from: string, to: string): Promise<boolean> {
  if (!(await fs.exists(to))) return false;
  const json = await fs.readText?.(join(from, "package.json")).catch(() => "");
  for (const folder of entryFolders(json ?? "")) {
    if (await fs.exists(join(to, folder))) continue;
    if (!(await fs.exists(join(from, folder)))) continue;
    if (!fs.copyDir) return false;
    await fs.copyDir(join(from, folder), join(to, folder));
  }
  return true;
}

/**
 * Makes `rel`'s `node_modules` visible in the worktree. When it holds packages of this same
 * repo (a workspace), it becomes a real folder of links, where those packages lead to the
 * worktree's own copy: linked whole, a card that changes package A would have B checked
 * against the A of the main checkout.
 */
export async function linkFolder(
  fs: Fs,
  at: { repoPath: string; worktree: string; rel: string },
  type: "dir" | "junction",
): Promise<void> {
  const { repoPath, worktree, rel } = at;
  const from = join(repoPath, rel, DEPS);
  const to = join(worktree, rel, DEPS);
  const entries = await entriesOf(fs, repoPath, from);
  if (!fs.appendText || !entries.some((e) => e.own))
    return fs.symlink(from, to, type);
  await fs.appendText(join(to, MARK), "");
  for (const { name, own } of entries) {
    const ours =
      own !== undefined &&
      (await bringBuilt(fs, join(repoPath, own), join(worktree, own)));
    const target = ours ? join(worktree, own) : join(from, name);
    await fs.makeDir?.(join(to, name, ".."));
    await fs.symlink(target, join(to, name), type);
  }
}

/**
 * Takes away a folder `linkFolder` made: every link first, each only the link itself, then
 * what is left. False when the folder is not one of ours, or a link would not go.
 */
export async function dropLinkFolder(
  fs: Partial<LinkFs>,
  folder: string,
): Promise<boolean> {
  const { exists, listDir, isLink, unlink, removeDir } = fs;
  if (!exists || !listDir || !isLink || !unlink || !removeDir) return false;
  if (!(await exists(join(folder, MARK)))) return false;
  const dropIn = async (dir: string): Promise<void> => {
    for (const name of await listDir(dir)) {
      const path = join(dir, name);
      if (await isLink(path)) await unlink(path);
      else if (dir === folder && name.startsWith("@")) await dropIn(path);
    }
  };
  await dropIn(folder);
  await removeDir(folder);
  return true;
}
