// What a stopped builder left uncommitted survives the card being built again. Real git.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { worktreePath } from "../pipeline/worktree.js";
import { createGitRunner } from "../preflight/git.js";
import { keepLeftBranch } from "./cleanup.js";

const roots: string[] = [];
afterEach(() => {
  for (const d of roots.splice(0)) rmSync(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

function cardWorktree() {
  // The real path, as `rachetari` hands it over: a CI Windows tmpdir is a short name.
  const root = mkdtempSync(
    join(realpathSync.native(tmpdir()), "rachetari-keep-"),
  );
  roots.push(root);
  const repo = join(root, "app");
  git(root, "init", "-q", "-b", "develop", repo);
  git(repo, "config", "user.email", "t@example.test");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "commit.gpgsign", "false");
  git(repo, "config", "core.autocrlf", "false");
  writeFileSync(join(repo, "a.txt"), "a\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  const wt = worktreePath(repo, "T-1");
  git(repo, "worktree", "add", "-q", "-b", "card/T-1", wt, "develop");
  const keep = () =>
    keepLeftBranch(
      { git: createGitRunner() },
      { repoPath: repo, cardId: "T-1", base: "develop", runId: "r1" },
    );
  return { repo, wt, keep };
}
const TAG = "rachetari/held/T-1/r1";

describe("keepLeftBranch", { timeout: 60_000 }, () => {
  it("keeps edited and new files under the tag, past a commit hook that refuses them", async () => {
    const { repo, wt, keep } = cardWorktree();
    const hooks = join(repo, "hooks");
    mkdirSync(hooks);
    writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n", {
      mode: 0o755,
    });
    git(repo, "config", "core.hooksPath", hooks);
    writeFileSync(join(wt, "a.txt"), "edited\n");
    writeFileSync(join(wt, "new.txt"), "new\n");

    expect(await keep()).toBe(TAG);
    expect(git(repo, "show", `${TAG}:a.txt`)).toBe("edited");
    expect(git(repo, "show", `${TAG}:new.txt`)).toBe("new");
    expect(existsSync(wt)).toBe(false);
    expect(git(repo, "branch", "--list", "card/T-1")).toBe("");
  });

  it("adds no commit when the worktree is clean", async () => {
    const { repo, keep } = cardWorktree();
    expect(await keep()).toBe(TAG);
    expect(git(repo, "rev-parse", TAG)).toBe(git(repo, "rev-parse", "develop"));
  });

  it("drops nothing when the work can't be committed", async () => {
    const { repo, wt, keep } = cardWorktree();
    writeFileSync(join(wt, "new.txt"), "new\n");
    writeFileSync(join(repo, ".git", "worktrees", "T-1", "index.lock"), "");
    expect(await keep()).toBeUndefined();
    expect(existsSync(join(wt, "new.txt"))).toBe(true);
    expect(git(repo, "branch", "--list", "card/T-1")).toContain("card/T-1");
  });
});
