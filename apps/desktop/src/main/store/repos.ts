// Personal state: the list of local repo folders the user has added. Lives in
// `app.getPath('userData')` (never the repo) per the plan's state split.
import { basename, join } from "node:path";

import { app } from "electron";

import { type RepoEntry, RepoList } from "../../shared/ipc";
import { readStore, saveStore } from "./json-file";

function storePath(): string {
  return join(app.getPath("userData"), "repos.json");
}

// Serialize read-modify-write mutations so two concurrent add/remove calls can't
// each read the old list and clobber the other's write. Reads don't need it.
let writeChain: Promise<unknown> = Promise.resolve();
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  // Keep the chain alive even if a mutation rejects.
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** The saved repos; a missing or unreadable file reads as none. */
export async function listRepos(): Promise<RepoEntry[]> {
  return (await readStore(storePath(), RepoList, () => [])).value;
}

/** Add a repo folder (idempotent by path); returns the updated, sorted list. */
export function addRepo(path: string): Promise<RepoEntry[]> {
  return withLock(async () => {
    const read = await readStore(storePath(), RepoList, () => []);
    const repos = read.value;
    if (!repos.some((r) => r.path === path)) {
      repos.push({ path, name: basename(path) });
      repos.sort((a, b) => a.name.localeCompare(b.name));
      await saveStore(storePath(), read, repos);
    }
    return repos;
  });
}

export function removeRepo(path: string): Promise<RepoEntry[]> {
  return withLock(async () => {
    const read = await readStore(storePath(), RepoList, () => []);
    const repos = read.value.filter((r) => r.path !== path);
    await saveStore(storePath(), read, repos);
    return repos;
  });
}
