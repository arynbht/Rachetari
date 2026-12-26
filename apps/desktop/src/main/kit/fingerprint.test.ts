import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { kitFixture, type KitFixture } from "../../../test/kit-fixture";
import { kitFingerprint } from "./fingerprint";
import { showAll } from "./git-run";
import { type KitEvent, readKit, watchRepo } from "./watch";

let fx: KitFixture;
let scratch: string;
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: fx.repo, encoding: "utf8" });

beforeAll(() => {
  fx = kitFixture();
  scratch = mkdtempSync(join(tmpdir(), "fingerprint-"));
}, 60_000);
afterAll(() => {
  fx.remove();
  rmSync(scratch, { recursive: true, force: true });
});

/** How many git processes `run` starts, helpers included. */
async function gitStarted(run: () => Promise<unknown>): Promise<number> {
  const traces = mkdtempSync(join(scratch, "trace-"));
  process.env.GIT_TRACE2_EVENT = traces;
  try {
    await run();
  } finally {
    delete process.env.GIT_TRACE2_EVENT;
  }
  return readdirSync(traces).length;
}

describe("the kit fingerprint", { timeout: 30_000 }, () => {
  it.each<[string, () => void]>([
    ["a branch", () => git("branch", "card/T-0900", "card/T-0004")],
    ["packed refs", () => git("pack-refs", "--all")],
    ["a branch deleted from them", () => git("branch", "-D", "card/T-0900")],
    ["a commit", () => git("commit", "--allow-empty", "-m", "one")],
    [
      "a worktree on a new branch",
      () => git("worktree", "add", "-b", "card/T-0901", join(scratch, "tree")),
    ],
    [
      "a commit in that worktree",
      () =>
        git("-C", join(scratch, "tree"), "commit", "--allow-empty", "-m", "a"),
    ],
    ["a fetch", () => (fx.commitOnOrigin("x.md", "x\n"), git("fetch", "-q"))],
    ["a detached HEAD", () => git("checkout", "-q", "--detach")],
    ["CARD.md", () => writeFileSync(join(fx.repo, "CARD.md"), "# edited\n")],
  ])("changes with %s, and holds without one", async (_what, change) => {
    const before = await kitFingerprint(fx.repo);
    expect(await kitFingerprint(fx.repo)).toBe(before);
    change();
    expect(await kitFingerprint(fx.repo)).not.toBe(before);
  });

  it("reads a linked worktree's own HEAD and the shared refs", async () => {
    const tree = join(scratch, "linked");
    git("worktree", "add", "--detach", tree);
    const marks = [await kitFingerprint(tree)];
    execFileSync("git", ["checkout", "-q", "--detach", "HEAD~1"], {
      cwd: tree,
    });
    marks.push(await kitFingerprint(tree));
    git("branch", "card/T-0902");
    marks.push(await kitFingerprint(tree));
    expect(new Set(marks).size).toBe(3);
  });

  it("fails once the repo is gone, and works again when it's back", async () => {
    const repo = join(scratch, "comes-and-goes");
    const init = () => {
      mkdirSync(repo);
      execFileSync("git", ["init", "-q", repo]);
    };
    init();
    await kitFingerprint(repo);
    rmSync(repo, { recursive: true });
    await expect(kitFingerprint(repo)).rejects.toThrow();
    init();
    expect(await kitFingerprint(repo)).toContain("HEAD");
  });
});

describe("the watcher when nothing changes", { timeout: 30_000 }, () => {
  it("starts no git process, and still sees the next change", async () => {
    const seen: KitEvent[] = [];
    const watcher = watchRepo(fx.repo, (e) => seen.push(e), { intervalMs: 20 });
    await watcher.ready;
    expect(await gitStarted(() => readKit(fx.repo))).toBeGreaterThan(0);
    expect(
      await gitStarted(() => new Promise((r) => setTimeout(r, 1000))),
    ).toBe(0);
    git("branch", "card/T-0903", "card/T-0004");
    await expect
      .poll(() => {
        const last = seen.at(-1);
        return last?.kind === "snapshot"
          ? last.snapshot.cards.map((c) => c.branch)
          : [];
      })
      .toContain("card/T-0903");
    await watcher.stop();
  });
});

describe("several files in one git call", () => {
  it("gives each text exactly, and null for one that isn't there", async () => {
    const texts = {
      "a.md": "one\ntwo\n",
      "empty.md": "",
      "bare.md": "no newline, café",
      "sly.md": "found\nx missing\n",
    };
    const tree = join(scratch, "texts");
    git("worktree", "add", "--detach", tree);
    for (const [name, text] of Object.entries(texts))
      writeFileSync(join(tree, name), text);
    const inTree = (...args: string[]) =>
      execFileSync("git", ["-c", "core.autocrlf=false", ...args], {
        cwd: tree,
        encoding: "utf8",
      });
    inTree("add", ".");
    inTree("commit", "-qm", "texts");
    const ref = inTree("rev-parse", "HEAD").trim();
    const names = ["gone.md", ...Object.keys(texts), "gone-too.md"];
    expect(
      await showAll(
        fx.repo,
        names.map((n) => `${ref}:${n}`),
      ),
    ).toEqual([null, ...Object.values(texts), null]);
  });
});
