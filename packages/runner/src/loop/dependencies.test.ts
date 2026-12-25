import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { createGitRunner } from "../preflight/git.js";
import { mergedOnBase, waitsOnOrigin } from "./dependencies.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A real repo on `develop` with one commit; `git` runs in it. */
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "rachetari-merged-"));
  dirs.push(dir);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.email=t@t", "-c", "user.name=t", ...args],
      {
        cwd: dir,
        encoding: "utf8",
      },
    );
  git("init", "-q", "-b", "develop");
  const commit = (msg: string) =>
    git("commit", "-q", "--allow-empty", "-m", msg);
  commit("start");
  /** A branch off `from` with one commit; leaves it checked out. */
  const branch = (name: string, from = "develop") => {
    git("checkout", "-q", "-b", name, from);
    commit(`work on ${name}`);
  };
  /** `git merge --no-ff <from>` into `into`, with git's own message unless one is given. */
  const merge = (from: string, into: string, msg?: string) => {
    git("checkout", "-q", into);
    git("merge", "-q", "--no-ff", ...(msg ? ["-m", msg] : ["--no-edit"]), from);
  };
  const merged = (id: string, base = "develop") =>
    mergedOnBase(createGitRunner(), dir, base, id);
  const waits = (id: string) =>
    waitsOnOrigin(createGitRunner(), dir, "develop", id);
  /** `cards/<id>.md` with this status, committed on the branch checked out. */
  const card = (id: string, status: string) => {
    mkdirSync(join(dir, "cards"), { recursive: true });
    writeFileSync(
      join(dir, "cards", `${id}.md`),
      `---\nid: ${id}\nstatus: ${status}\n---\n# ${id} · a thing\n`,
    );
    git("add", "cards");
    commit(`card ${id}: ${status}`);
  };
  return { git, branch, commit, merge, merged, waits, card };
}

describe("mergedOnBase, against real git", { timeout: 30_000 }, () => {
  it("finds a card merged straight into the base", async () => {
    const r = repo();
    r.branch("card/T-0001");
    r.merge("card/T-0001", "develop");
    expect(await r.merged("T-0001")).toBe(true);
    expect(await r.merged("T-000")).toBe(false);
  });

  it("finds a card whose merge came in with another branch (trial F41)", async () => {
    const r = repo();
    r.branch("trial");
    r.branch("card/T-0001", "trial");
    r.merge("card/T-0001", "trial");
    r.branch("card/T-0002", "trial");
    r.merge(
      "card/T-0002",
      "trial",
      "Merge pull request #7 from someone/card/T-0002",
    );
    r.merge("trial", "develop");
    expect(await r.merged("T-0001")).toBe(true);
    expect(await r.merged("T-0002")).toBe(true);
    expect(await r.merged("T-0003")).toBe(false);
  });

  it("finds a squash-merged card, whose PR waited on origin until then", async () => {
    const r = repo();
    r.card("T-0001", "ready");
    expect(await r.waits("T-0001")).toBe(false);
    r.branch("card/T-0001");
    r.card("T-0001", "done");
    r.git("update-ref", "refs/remotes/origin/card/T-0001", "HEAD");
    r.git("checkout", "-q", "develop");
    expect(await r.merged("T-0001")).toBe(false);
    expect(await r.waits("T-0001")).toBe(true);
    r.git("merge", "-q", "--squash", "card/T-0001");
    r.commit("feat: a thing (#1)");
    expect(await r.merged("T-0001")).toBe(true);
  });

  it("does not take a merge into the card's branch for a merge of the card", async () => {
    const r = repo();
    r.branch("card/T-0001");
    r.branch("trial");
    r.merge("trial", "card/T-0001");
    // Another branch cut from the unfinished card lands on the base.
    r.branch("other", "card/T-0001");
    r.merge("other", "develop");
    expect(await r.merged("T-0001")).toBe(false);
  });

  it("does not take an unfinished card merged into another card's branch for merged", async () => {
    const r = repo();
    r.branch("card/T-0001");
    r.branch("card/T-0002");
    r.merge("card/T-0001", "card/T-0002");
    r.merge("card/T-0002", "develop");
    expect(await r.merged("T-0001")).toBe(false);
    expect(await r.merged("T-0002")).toBe(true);
  });
});
