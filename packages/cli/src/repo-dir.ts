import { realpathSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The project's folder as git names it. Opened through a link, or by a Windows short name
 * (`RUNNER~1`), the same folder has another spelling, and then the runner doesn't
 * recognise its own worktrees in `git worktree list` and leaves them behind.
 */
export function repoDir(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}
