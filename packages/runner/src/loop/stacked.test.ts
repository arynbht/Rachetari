import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { claudeJson, fakePipelineDeps, fakeProc } from "../pipeline/fakes.js";
import type { PrOpener, ProcessSpec } from "../pipeline/types.js";
import { createGitRunner } from "../preflight/git.js";
import { stackOn } from "./dependencies.js";
import { ends, laneInput } from "./lane-fakes.js";
import { runLoop } from "./run-loop.js";
import type { CardState, LoopCard } from "./types.js";

// Real git, fake agents: a card whose parent is still a pull request is built on it (4.17).

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function repo() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "rachetari-stack-")));
  dirs.push(root);
  const dir = join(root, "app");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  execFileSync("git", ["init", "-q", "--bare", join(root, "origin.git")]);
  execFileSync("git", ["init", "-q", "-b", "develop", dir]);
  git("config", "user.email", "t@t");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "start.ts"), "export {};\n");
  git("add", ".");
  git("commit", "-qm", "start");
  git("remote", "add", "origin", join(root, "origin.git"));
  git("push", "-q", "-u", "origin", "develop");
  return { dir, git };
}

const card = (id: string, over: Partial<LoopCard> = {}): LoopCard => ({
  cardId: id,
  cardPath: `cards/${id}.md`,
  cardText: `card ${id}`,
  filesInScope: [`src/${id}.ts`],
  gate: "low",
  ...over,
});

/** A builder that writes `src/<card>.ts`, a reviewer that approves, and the PRs opened. */
async function run(dir: string, cards: LoopCard[]) {
  const reviews: string[] = [];
  const prs: Array<Parameters<PrOpener["open"]>[0]> = [];
  const { proc } = fakeProc((s: ProcessSpec) => {
    if (s.bin !== "claude") return {};
    const brief = s.input ?? "";
    if (brief.includes("Commit to review")) {
      reviews.push(brief);
      const result = JSON.stringify({ approved: true, findings: [] });
      return { stdout: claudeJson({ result }) };
    }
    const id = /Card id: (\S+)/.exec(brief)?.[1] ?? "";
    writeFileSync(
      join(s.cwd, "src", `${id}.ts`),
      `export const x = "${id}";\n`,
    );
    return { stdout: claudeJson({ result: "built" }) };
  });
  const files = new Map<string, string>();
  const sum = await runLoop(
    {
      pipeline: fakePipelineDeps(createGitRunner(), proc, {
        prs: {
          open(a) {
            prs.push(a);
            const url = `https://example.test/o/r/pull/${prs.length}`;
            return Promise.resolve({ ok: true, url });
          },
        },
      }),
      preflight: undefined as never,
      preflightFn: () => Promise.resolve({ ok: true, results: [] }),
      store: {
        writeAtomic: (p, t) => Promise.resolve(void files.set(p, t)),
        readText: (p) => Promise.resolve(files.get(p)),
      },
    },
    laneInput(cards, {
      repoPath: dir,
      config: { riskPaths: { auth: ["src/a.ts"] }, review: "per-card" },
    }),
  );
  return { sum, prs, reviews };
}

describe("a card that needs an open pull request", { timeout: 60_000 }, () => {
  it("is built on its branch, judged on its own changes, and never merged", async () => {
    const { dir, git } = repo();
    const start = git("rev-parse", "develop");
    const { sum, prs, reviews } = await run(dir, [
      card("a", { gate: "needs-you" }),
      card("b", { dependsOn: ["a"] }),
      card("c", { dependsOn: ["b"] }),
    ]);
    expect(ends(sum)).toEqual(["pr-opened", "pr-opened", "pr-opened"]);
    expect(git("rev-parse", "develop")).toBe(start);
    expect(git("ls-tree", "--name-only", "card/c", "src/").split("\n")).toEqual(
      ["src/a.ts", "src/b.ts", "src/c.ts", "src/start.ts"],
    );
    expect(sum.state.cards.map((c) => c.lines)).toEqual([1, 1, 1]);
    expect(reviews.map((r) => /Base: (\S+)/.exec(r)?.[1])).toEqual([
      "develop",
      "card/a",
      "card/b",
    ]);
    expect(prs.map((p) => p.base)).toEqual(["develop", "develop", "develop"]);
    expect(prs[0]?.body).not.toContain("first");
    expect(prs[1]?.body).toContain(
      "Merge https://example.test/o/r/pull/1 first. This card is built on card/a",
    );
    expect(prs[1]?.body).toContain(
      "https://example.test/o/r/compare/card/a...card/b",
    );
  });

  it("waits for the owner when no one branch has all it needs", async () => {
    const { dir } = repo();
    const { sum } = await run(dir, [
      card("a", { gate: "needs-you" }),
      card("b", { gate: "needs-you" }),
      card("c", { dependsOn: ["a", "b"] }),
    ]);
    expect(ends(sum)).toEqual(["pr-opened", "pr-opened", "parent-held"]);
    expect(sum.state.cards[2]?.outcome).toMatchObject({
      detail:
        "needs work from more than one branch; merge https://example.test/o/r/pull/1 and https://example.test/o/r/pull/2, then start a new run",
    });
  });

  it("does not build on a branch that lacks a merged card it also needs", async () => {
    const { dir, git } = repo();
    git("branch", "card/a");
    git("commit", "-q", "--allow-empty", "-m", "b landed later");
    const state = (c: LoopCard, outcome?: CardState["outcome"]): CardState => ({
      card: c,
      status: outcome ? "done" : "pending",
      ...(outcome ? { outcome } : {}),
    });
    const child = state(card("c", { dependsOn: ["a", "b"] }));
    const cards = (sha: string) => [
      state(card("a"), { kind: "pr-opened", url: "u" }),
      state(card("b"), { kind: "merged", sha }),
      child,
    ];
    const on = async (sha: string) =>
      stackOn(createGitRunner(), { repoPath: dir, cards: cards(sha) }, child);
    expect((await on("develop")).problem).toContain("more than one branch");
    expect((await on("develop~1")).on).toEqual({ branch: "card/a", url: "u" });
  });
});
