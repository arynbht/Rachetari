import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createGitRunner } from "../preflight/git.js";
import { runChecks } from "./checks.js";
import { diffBase } from "./diff-base.js";
import { fakeProc } from "./fakes.js";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  });

async function commit(cwd: string, file: string): Promise<void> {
  await writeFile(join(cwd, file), `${file}\n`);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-qm", file);
}

/** Two copies of one repo, as two runners have: `mine` holds the card, `other` moves develop. */
async function twoRunners() {
  const root = await mkdtemp(join(tmpdir(), "rachetari-base-"));
  dirs.push(root);
  const mine = join(root, "mine");
  const other = join(root, "other");
  git(root, "init", "-q", "--bare", "-b", "develop", "hub.git");
  git(root, "clone", "-q", "hub.git", "mine");
  git(mine, "checkout", "-q", "-B", "develop");
  await commit(mine, "base.ts");
  git(mine, "push", "-q", "-u", "origin", "develop");
  git(root, "clone", "-q", "hub.git", "other");
  git(mine, "checkout", "-q", "-b", "card/T-1");
  await commit(mine, "card.ts");
  return { mine, other };
}

const checks = (cwd: string, filesInScope: string[]) =>
  runChecks(
    { git: createGitRunner(), proc: fakeProc(() => ({})).proc, env: {} },
    {
      cwd,
      base: "develop",
      filesInScope,
      riskPaths: {},
      platform: "linux",
      timeoutMs: 10_000,
    },
  );

describe("what a card's changes are measured against (trial F51)", () => {
  it("does not count another runner's merged files as the card's", async () => {
    const { mine, other } = await twoRunners();
    await commit(other, "theirs.ts");
    git(other, "push", "-q", "origin", "develop");
    git(mine, "fetch", "-q", "origin", "develop");
    git(mine, "merge", "-q", "--no-edit", "origin/develop");

    expect(await diffBase(createGitRunner(), mine, "develop")).toBe(
      "origin/develop",
    );
    const report = await checks(mine, ["card.ts"]);
    expect(report.outOfScope).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("still holds a file of the card's own that is out of scope", async () => {
    const { mine, other } = await twoRunners();
    await commit(other, "theirs.ts");
    git(other, "push", "-q", "origin", "develop");
    git(mine, "fetch", "-q", "origin", "develop");
    git(mine, "merge", "-q", "--no-edit", "origin/develop");

    const report = await checks(mine, ["something-else.ts"]);
    expect(report.outOfScope.map((f) => f.path)).toEqual(["card.ts"]);
  });

  it("keeps the local base before the card has merged the newer one", async () => {
    const { mine, other } = await twoRunners();
    await commit(other, "theirs.ts");
    git(other, "push", "-q", "origin", "develop");
    git(mine, "fetch", "-q", "origin", "develop");
    expect(await diffBase(createGitRunner(), mine, "develop")).toBe("develop");
  });

  it("keeps a local base with unpushed commits, or with no remote", async () => {
    const { mine } = await twoRunners();
    git(mine, "checkout", "-q", "develop");
    await commit(mine, "unpushed.ts");
    git(mine, "checkout", "-q", "-b", "card/T-2");
    expect(await diffBase(createGitRunner(), mine, "develop")).toBe("develop");
    git(mine, "remote", "remove", "origin");
    expect(await diffBase(createGitRunner(), mine, "develop")).toBe("develop");
  });
});
