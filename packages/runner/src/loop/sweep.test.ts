// The sweep of what merged work leaves behind, against real git with a real bare origin.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createGitRunner } from "../preflight/git.js";
import {
  applySweep,
  planSweep,
  type PullRef,
  type SweepItem,
} from "./sweep.js";

// The real path, as `rachetari` hands it over: a CI Windows tmpdir is a short name.
const root = mkdtempSync(
  join(realpathSync.native(tmpdir()), "rachetari-sweep-"),
);
const repo = join(root, "app");
const wt = (name: string) => join(root, "app.wt", name);
const runner = createGitRunner();
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
const slash = (p: string) => p.split("\\").join("/");

/** A branch with one commit of its own, pushed. */
const branch = (name: string) => {
  git(repo, "switch", "-qc", name, "develop");
  writeFileSync(join(repo, name.replaceAll("/", "-")), name);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", name);
  git(repo, "push", "-q", "origin", name);
  git(repo, "switch", "-q", "develop");
};
const merge = (name: string) =>
  git(repo, "merge", "-q", "--no-ff", "-m", `Merge ${name}`, name);
const pull = (name: string, state: PullRef["state"], n: number): PullRef => ({
  number: n,
  state,
  headRefName: name,
  headRefOid: git(repo, "rev-parse", name),
  baseRefName: "develop",
});

let prs: PullRef[];
let items: SweepItem[];
const verdict = (kind: SweepItem["kind"], name: string) => {
  const i = items.find((x) => x.kind === kind && slash(x.name) === slash(name));
  return i && `${i.sweep ? "sweep" : "keep"}: ${i.why}`;
};

beforeAll(async () => {
  git(root, "init", "-q", "--bare", "-b", "develop", "origin.git");
  git(root, "init", "-q", "-b", "develop", repo);
  for (const [k, v] of [
    ["user.email", "t@example.test"],
    ["user.name", "t"],
    ["core.autocrlf", "false"],
    ["commit.gpgsign", "false"],
  ] as const)
    git(repo, "config", k, v);
  writeFileSync(join(repo, ".gitignore"), ".env*\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  git(repo, "remote", "add", "origin", join(root, "origin.git"));
  for (const b of [
    "card/T-1",
    "card/T-2",
    "chore/squashed",
    "chore/open",
    "feat/rejected",
    "card/dirty",
    "card/secret",
    "card/moved",
  ])
    branch(b);
  for (const b of ["card/T-1", "card/dirty", "card/secret", "card/moved"])
    merge(b);
  git(repo, "push", "-q", "origin", "develop");
  git(repo, "branch", "card/just-claimed");
  for (const b of ["card/T-1", "card/dirty", "card/secret"])
    git(repo, "worktree", "add", "-q", wt(b.slice(5)), b);
  git(repo, "worktree", "add", "-q", "--detach", wt("detached"), "card/T-1");
  writeFileSync(join(wt("dirty"), "half-done"), "x");
  writeFileSync(join(wt("secret"), ".env.local"), "x");
  prs = [
    pull("chore/squashed", "MERGED", 7),
    pull("chore/open", "OPEN", 8),
    pull("feat/rejected", "CLOSED", 9),
  ];
  items = await planSweep(runner, {
    repoPath: repo,
    integration: "develop",
    prs,
  });
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("planSweep", () => {
  it("sweeps merged work of any name: branch, remote branch and worktree", () => {
    expect(verdict("worktree", wt("T-1"))).toBe("sweep: merged into develop");
    expect(verdict("local", "card/T-1")).toBe("sweep: merged into develop");
    expect(verdict("remote", "card/T-1")).toBe("sweep: merged into develop");
    expect(verdict("remote", "chore/squashed")).toBe("sweep: PR #7 merged");
  });
  it("keeps what isn't merged, and says why", () => {
    expect(verdict("remote", "card/T-2")).toMatch(/^keep: not merged, last/);
    expect(verdict("remote", "chore/open")).toBe("keep: open PR #8");
    expect(verdict("remote", "feat/rejected")).toContain("PR #9 was closed");
    expect(verdict("local", "develop")).toBe("keep: protected");
  });
  it("keeps a branch just cut: with no commit yet it only looks merged", () => {
    expect(verdict("local", "card/just-claimed")).toMatch(/^keep: not merged/);
  });
  it("keeps a worktree with work, a secret or no branch, and the branch in it", () => {
    expect(verdict("worktree", wt("dirty"))).toContain("uncommitted changes");
    expect(verdict("worktree", wt("secret"))).toContain("holds .env.local");
    expect(verdict("worktree", wt("detached"))).toContain("keep: on no branch");
    expect(verdict("local", "card/dirty")).toContain("keep: ");
  });
  it("judges only the branches it is asked about", async () => {
    const some = await planSweep(runner, {
      repoPath: repo,
      integration: "develop",
      prs,
      only: (b) => b.startsWith("card/"),
    });
    expect(some.some((i) => i.name === "chore/squashed")).toBe(false);
    expect(some.some((i) => i.name === "card/T-1")).toBe(true);
  });
});

describe("applySweep", () => {
  it("removes what was marked, and leaves a branch that moved since", async () => {
    git(repo, "switch", "-q", "card/moved");
    git(repo, "commit", "-q", "--allow-empty", "-m", "more");
    git(repo, "push", "-q", "origin", "card/moved");
    git(repo, "switch", "-q", "develop");
    const only = (...names: string[]) =>
      items.filter((i) => names.some((n) => slash(i.name) === slash(n)));
    expect(
      await applySweep(
        runner,
        only("card/T-1", wt("T-1"), "chore/squashed", "card/T-2"),
        { repoPath: repo },
      ),
    ).toEqual([]);
    const failed = await applySweep(runner, only("card/moved"), {
      repoPath: repo,
    });
    expect(failed).toHaveLength(2);
    const left = git(repo, "ls-remote", "--heads", "origin");
    expect(left).not.toMatch(/card\/T-1$|chore\/squashed/m);
    expect(left).toMatch(/card\/T-2$/m);
    expect(left).toMatch(/card\/moved$/m);
    expect(git(repo, "branch", "--list", "card/T-1")).toBe("");
    expect(git(repo, "branch", "--list", "card/moved")).not.toBe("");
    expect(git(repo, "worktree", "list")).not.toContain("app.wt/T-1 ");
  });
});
