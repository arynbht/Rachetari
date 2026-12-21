import { describe, expect, it } from "vitest";

import { fakeGit } from "../pipeline/fakes.js";
import { worktreePath } from "../pipeline/worktree.js";
import {
  cleanupMerged,
  discardCardWork,
  inspectCardBranch,
  isProtectedBranch,
} from "./cleanup.js";

const repo = "/r/app";
const wt = worktreePath(repo, "c1");
const has = (a: string[], ...w: string[]) => w.every((x) => a.includes(x));

/** A merged card whose worktree is registered, clean and fully pushed. */
function mergedGit(extra: Parameters<typeof fakeGit>[0] = []) {
  return fakeGit([
    ...extra,
    [(a) => has(a, "worktree", "list"), { stdout: `worktree ${wt}\nHEAD x\n` }],
    [(a) => has(a, "rev-parse"), { stdout: "tip1\n" }],
    [(a) => has(a, "rev-list"), { stdout: "0\n" }],
  ]);
}
const cmds = (calls: Array<{ args: string[] }>) =>
  calls.map((c) => c.args.join(" "));

describe("cleanupMerged", () => {
  it("verifies, removes the worktree, prunes, deletes local then remote, in order", async () => {
    const { git, calls } = mergedGit();
    const r = await cleanupMerged(git, {
      repoPath: repo,
      cardId: "c1",
      base: "develop",
    });
    expect(r.status).toBe("cleaned");
    const c = cmds(calls);
    const at = (s: string) => c.findIndex((x) => x.startsWith(s));
    expect(c.some((x) => x === "merge-base --is-ancestor tip1 develop")).toBe(
      true,
    );
    expect(at("merge-base")).toBeLessThan(at("worktree remove"));
    expect(at("worktree remove")).toBeLessThan(at("worktree prune"));
    expect(at("worktree prune")).toBeLessThan(at("branch -d card/c1"));
    expect(at("branch -d card/c1")).toBeLessThan(
      at("push origin --delete card/c1"),
    );
    expect(c.some((x) => x.includes("--force") || x.includes("-D"))).toBe(
      false,
    );
  });

  it.each(["main", "staging", "develop", "refs/heads/main", "refit/4.3-x"])(
    "refuses protected branch %s and runs no git",
    async (branch) => {
      expect(isProtectedBranch(branch)).toBe(true);
      const { git, calls } = mergedGit();
      const r = await cleanupMerged(git, {
        repoPath: repo,
        cardId: "c1",
        base: "develop",
        branch,
      });
      expect(r.status).toBe("refused");
      expect(calls).toHaveLength(0);
    },
  );

  it("changes nothing when the branch is not an ancestor of base", async () => {
    const { git, calls } = mergedGit([
      [(a) => has(a, "merge-base"), { code: 1 }],
    ]);
    const r = await cleanupMerged(git, {
      repoPath: repo,
      cardId: "c1",
      base: "develop",
    });
    expect(r.status).toBe("not-merged");
    expect(cmds(calls).some((x) => /remove|branch -d|--delete/.test(x))).toBe(
      false,
    );
  });

  it("pauses on uncommitted changes in the worktree", async () => {
    const { git, calls } = mergedGit([
      [(a) => has(a, "status"), { stdout: " M a.ts\n" }],
    ]);
    const r = await cleanupMerged(git, {
      repoPath: repo,
      cardId: "c1",
      base: "develop",
    });
    expect(r.status).toBe("paused");
    expect(r.detail).toMatch(/uncommitted/);
    expect(cmds(calls).some((x) => /worktree remove|branch -d/.test(x))).toBe(
      false,
    );
  });

  it("pauses on unpushed commits", async () => {
    const { git, calls } = mergedGit([
      [(a) => has(a, "rev-list"), { stdout: "2\n" }],
    ]);
    const r = await cleanupMerged(git, {
      repoPath: repo,
      cardId: "c1",
      base: "develop",
    });
    expect(r.status).toBe("paused");
    expect(r.detail).toMatch(/unpushed/);
    expect(cmds(calls).some((x) => /worktree remove/.test(x))).toBe(false);
  });

  it("is safe to repeat: no worktree and no branch just prunes and tries the remote", async () => {
    const { git, calls } = fakeGit([
      [(a) => has(a, "rev-parse"), { code: 1 }],
      [
        (a) => has(a, "--delete"),
        {
          code: 1,
          stderr: "error: unable to delete: remote ref does not exist",
        },
      ],
    ]);
    const r = await cleanupMerged(git, {
      repoPath: repo,
      cardId: "c1",
      base: "develop",
    });
    expect(r.status).toBe("cleaned");
    expect(cmds(calls).some((x) => x.startsWith("branch -d"))).toBe(false);
  });

  it("reports a failed branch delete", async () => {
    const { git } = mergedGit([
      [(a) => has(a, "branch", "-d"), { code: 1, stderr: "not fully merged" }],
    ]);
    const r = await cleanupMerged(git, {
      repoPath: repo,
      cardId: "c1",
      base: "develop",
    });
    expect(r.status).toBe("failed");
  });
});

describe("resume helpers", () => {
  it("finds a card merge on base by its merge commit", async () => {
    const { git } = fakeGit([[(a) => has(a, "log"), { stdout: "abc123\n" }]]);
    expect(await inspectCardBranch(git, repo, "c1", "develop")).toEqual({
      state: "merged",
      sha: "abc123",
    });
  });

  it("an unmerged or missing branch is not merged, even at the base tip", async () => {
    const un = fakeGit([[(a) => has(a, "rev-parse"), { stdout: "t\n" }]]);
    expect((await inspectCardBranch(un.git, repo, "c1", "develop")).state).toBe(
      "unmerged",
    );
    const none = fakeGit([[(a) => has(a, "rev-parse"), { code: 1 }]]);
    expect(
      (await inspectCardBranch(none.git, repo, "c1", "develop")).state,
    ).toBe("missing");
  });

  it("discards stale card work with force, only for the card branch", async () => {
    const { git, calls } = fakeGit([
      [(a) => has(a, "worktree", "list"), { stdout: `worktree ${wt}\n` }],
    ]);
    await discardCardWork(git, repo, "c1");
    expect(cmds(calls)).toEqual([
      "worktree list --porcelain",
      `worktree remove --force ${wt}`,
      "worktree prune",
      "branch -D card/c1",
    ]);
  });
});
