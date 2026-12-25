import { execFileSync } from "node:child_process";
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createGitRunner } from "../preflight/git.js";
import { excludeLinkedDeps } from "./link-deps.js";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" });

const realFs = {
  readText: (p: string) => readFile(p, "utf8"),
  appendText: (p: string, t: string) => appendFile(p, t, "utf8"),
};

describe("the worktree's node_modules link, against real git", () => {
  it.skipIf(process.platform === "win32")(
    "is left out of `git add -A` once excluded",
    async () => {
      const root = await mkdtemp(join(tmpdir(), "rachetari-link-"));
      dirs.push(root);
      const repo = join(root, "app");
      await mkdir(join(repo, "node_modules"), { recursive: true });
      git(root, "init", "-q", "-b", "develop", repo);
      await appendFile(join(repo, ".gitignore"), "node_modules/\n");
      git(repo, "add", "-A");
      git(
        repo,
        "-c",
        "user.email=t@t",
        "-c",
        "user.name=t",
        "commit",
        "-qm",
        "base",
      );
      const wt = join(root, "wt");
      git(repo, "worktree", "add", "-q", "-b", "card/a", wt);
      await symlink(
        join(repo, "node_modules"),
        join(wt, "node_modules"),
        "dir",
      );

      git(wt, "add", "-A", "--dry-run");
      expect(git(wt, "status", "--porcelain")).toContain("node_modules");

      expect(await excludeLinkedDeps(realFs, createGitRunner(), wt)).toBe(true);
      expect(git(wt, "status", "--porcelain")).toBe("");
      expect(await excludeLinkedDeps(realFs, createGitRunner(), wt)).toBe(
        false,
      );
    },
  );
});

describe("nested workspace links, against real git", () => {
  it.skipIf(process.platform === "win32")(
    "are left out of `git add -A` once excluded with nested",
    async () => {
      const root = await mkdtemp(join(tmpdir(), "rachetari-link-"));
      dirs.push(root);
      const repo = join(root, "app");
      await mkdir(join(repo, "packages", "api", "node_modules"), {
        recursive: true,
      });
      git(root, "init", "-q", "-b", "develop", repo);
      await appendFile(join(repo, ".gitignore"), "node_modules/\n");
      await appendFile(join(repo, "packages", "api", "index.ts"), "x\n");
      git(repo, "add", "-A");
      git(
        repo,
        "-c",
        "user.email=t@t",
        "-c",
        "user.name=t",
        "commit",
        "-qm",
        "base",
      );
      const wt = join(root, "wt");
      git(repo, "worktree", "add", "-q", "-b", "card/a", wt);
      await symlink(
        join(repo, "packages", "api", "node_modules"),
        join(wt, "packages", "api", "node_modules"),
        "dir",
      );
      expect(git(wt, "status", "--porcelain")).toContain("node_modules");
      expect(await excludeLinkedDeps(realFs, createGitRunner(), wt, true)).toBe(
        true,
      );
      expect(git(wt, "status", "--porcelain")).toBe("");
    },
  );
});
