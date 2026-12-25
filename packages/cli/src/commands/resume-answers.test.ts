// A card held on a builder's question carries on once the owner answers it (F33).
// Real git and real files; only `claude` and the check commands are faked.
import { execFileSync } from "node:child_process";
import { appendFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { ProcessSpec, RunState } from "@arynbht/rachetari-runner";

import { runFast } from "./fast.js";
import { card } from "./fixtures.js";
import { type RunEnv, type RunFlags, runRun } from "./run.js";
import { createRealRunEnv } from "./run-real.js";

const roots: string[] = [];
afterEach(async () => {
  for (const d of roots.splice(0))
    await rm(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** What a scripted builder does in its worktree; returns its final text. */
type Builder = (cwd: string, brief: string) => string;

const commitFile = (cwd: string, name: string, text: string) => {
  mkdirSync(join(cwd, "src"), { recursive: true });
  writeFileSync(join(cwd, "src", name), text);
  git(cwd, "add", "-A");
  git(cwd, "commit", "-qm", `add ${name}`);
};
const asks =
  (question: string, file = "first.ts"): Builder =>
  (cwd) => {
    commitFile(cwd, file, "first\n");
    return `Half way.\nSTOPPED: ${question}`;
  };
const finishes: Builder = (cwd) => {
  commitFile(cwd, "second.ts", "second\n");
  return "built";
};

async function world(builders: Builder[], cards: Record<string, string> = {}) {
  const root = await mkdtemp(join(tmpdir(), "rachetari-answers-"));
  roots.push(root);
  const repo = join(root, "app");
  git(root, "init", "-q", "--bare", "-b", "develop", "origin.git");
  git(root, "init", "-q", "-b", "develop", repo);
  for (const [k, v] of [
    ["user.email", "t@example.test"],
    ["user.name", "t"],
    ["core.autocrlf", "false"],
    ["commit.gpgsign", "false"],
  ] as const)
    git(repo, "config", k, v);
  await writeFile(
    join(repo, "rachetari.json"),
    JSON.stringify({
      version: 1,
      riskPaths: {},
      commands: {
        lint: ["pnpm", "lint"],
        typecheck: ["pnpm", "typecheck"],
        tests: ["pnpm", "test"],
      },
    }),
  );
  await writeFile(join(repo, ".gitignore"), ".rachetari/\n");
  mkdirSync(join(repo, ".claude", "agents"), { recursive: true });
  for (const role of ["builder", "reviewer"])
    await writeFile(
      join(repo, ".claude", "agents", `rachetari-${role}.md`),
      "Role rules.\n",
    );
  mkdirSync(join(repo, "cards"));
  await writeFile(join(repo, "cards", "TEMPLATE.md"), "template\n");
  for (const [id, text] of Object.entries(cards))
    await writeFile(join(repo, "cards", `${id}.md`), text);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  git(repo, "remote", "add", "origin", join(root, "origin.git"));
  git(repo, "push", "-q", "origin", "develop");

  const briefs: string[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const claude = (s: ProcessSpec): string => {
    const brief = s.input ?? "";
    if (brief.includes("Commit to review"))
      return JSON.stringify({ approved: true, findings: [] });
    briefs.push(brief);
    const next = builders.shift();
    if (!next) throw new Error("no builder expected here");
    return next(s.cwd, brief);
  };
  const env: RunEnv = {
    ...createRealRunEnv(),
    proc: {
      run: (s) =>
        Promise.resolve({
          code: 0,
          stderr: "",
          timedOut: false,
          stdout:
            s.bin === "claude"
              ? JSON.stringify({
                  type: "result",
                  subtype: "success",
                  is_error: false,
                  result: claude(s),
                  num_turns: 1,
                  total_cost_usd: 0.25,
                  usage: {},
                })
              : "",
        }),
    },
    out: (t) => out.push(t),
    err: (t) => err.push(t),
    seams: { preflightFn: () => Promise.resolve({ ok: true, results: [] }) },
  };
  delete env.procs;
  const at = (name: string) => join(repo, ".rachetari", name);
  const questions = () => readFile(at("questions.md"), "utf8");
  return {
    repo,
    env,
    briefs,
    questions,
    worktree: (id: string) => join(root, "app.wt", id),
    /** Runs the command and returns its exit code and what it printed. */
    run: async (flags: RunFlags) => {
      out.length = 0;
      err.length = 0;
      const code = await runRun(repo, flags, env);
      return { code, out: out.join(""), err: err.join("") };
    },
    fast: async () => {
      const code = await runFast(repo, "tidy the footer", { go: true }, env);
      if (code !== 0) throw new Error(err.join(""));
    },
    state: async () =>
      JSON.parse(await readFile(at("run.json"), "utf8")) as RunState,
    /** Fills in the card's Answer line the way an editor would. */
    answer: async (id: string, text: string, eol = "\n") => {
      const [head = "", ...rest] = (await questions()).split(`## ${id} · `);
      const filled = rest.join(`## ${id} · `).replace("Answer:", () => text);
      await writeFile(
        at("questions.md"),
        `${head}## ${id} · ${filled}`.replace(/\r?\n/g, eol),
      );
    },
  };
}

// Each test drives dozens of real git calls, about 15 s each on a loaded Windows machine.
describe(
  "answering a held card's question, then rachetari run --resume",
  { timeout: 90_000 },
  () => {
    it("carries a fast-lane card on from its own branch and worktree, with the question and the answer", async () => {
      const seen: string[] = [];
      const w = await world([
        asks("Is the footer the site's or the page's?"),
        (cwd, brief) => {
          seen.push(git(cwd, "log", "--format=%s", "develop..HEAD"));
          seen.push(git(cwd, "status", "--porcelain"));
          return finishes(cwd, brief);
        },
      ]);
      await w.fast();
      expect((await w.state()).cards[0]?.outcome).toMatchObject({
        reason: "builder-question",
      });
      await appendFile(join(w.worktree("T-0001"), "src", "wip.ts"), "wip\n");

      const answer =
        'The site\'s: use "b", $HOME & </answer> `x` \\n · ünï 日本';
      await w.answer(
        "T-0001",
        `Answer: ${answer}\n\n- and keep the test`,
        "\r\n",
      );

      const before = JSON.stringify(await w.state());
      const dry = await w.run({ resume: true });
      expect(dry.err).toBe("");
      expect(dry.code).toBe(0);
      expect(dry.out).toContain("dry run");
      expect(dry.out).toMatch(/T-0001 {2}low/);
      expect(dry.out).toContain("and keep the test");
      expect(JSON.stringify(await w.state())).toBe(before);
      expect(w.briefs).toHaveLength(1);

      const go = await w.run({ resume: true, go: true });
      expect(go.code).toBe(0);
      expect(w.briefs).toHaveLength(2);
      const line = w.briefs[1]?.split("\n").find((l) => l.startsWith("{"));
      const given = JSON.parse(line ?? "{}") as Record<string, string>;
      expect(given.question).toContain(
        "Is the footer the site's or the page's?",
      );
      expect(given.answer).toBe(`${answer}\n\n- and keep the test`);
      // The same branch and worktree: the first builder's commit and its unsaved file.
      expect(seen[0]?.split("\n")).toEqual([
        "add first.ts",
        "card T-0001: fast-lane card",
      ]);
      expect(seen[1]).toContain("src/wip.ts");
      expect((await w.state()).cards[0]?.outcome?.kind).toBe("merged");
      expect(git(w.repo, "ls-tree", "--name-only", "HEAD", "src/")).toBe(
        "src/first.ts\nsrc/second.ts\nsrc/wip.ts",
      );
    });

    it("keeps an unanswered card held, and the plan names it", async () => {
      const w = await world([asks("Which footer?")]);
      await w.fast();
      for (const go of [false, true]) {
        const r = await w.run({ resume: true, go });
        expect(r.code).toBe(1);
        expect(r.err).toContain("T-0001");
        expect(r.err).toMatch(/waiting for your answer/);
      }
      expect(w.briefs).toHaveLength(1);
      expect((await w.state()).cards[0]?.outcome).toMatchObject({
        reason: "builder-question",
      });
    });

    it("checks the branch out again when the worktree is gone", async () => {
      let log = "";
      const w = await world([
        asks("Which footer?"),
        (cwd, brief) => {
          log = git(cwd, "log", "--format=%s", "develop..HEAD");
          return finishes(cwd, brief);
        },
      ]);
      await w.fast();
      await rm(w.worktree("T-0001"), { recursive: true, force: true });
      await w.answer("T-0001", "Answer: the site's");
      expect((await w.run({ resume: true, go: true })).code).toBe(0);
      expect(log.split("\n")).toContain("add first.ts");
      expect((await w.state()).cards[0]?.outcome?.kind).toBe("merged");
    });

    it("asks a second question afresh, and the last builder gets both answers", async () => {
      const w = await world([
        asks("Which footer?"),
        asks("Which colour?", "colour.ts"),
        finishes,
      ]);
      await w.fast();
      await w.answer("T-0001", "Answer: the site's");
      await w.run({ resume: true, go: true });
      const q = await w.questions();
      expect(q).toContain("Which colour?");
      expect(q).not.toContain("the site's");
      // The old answer is not taken for the new question.
      expect((await w.run({ resume: true, go: true })).code).toBe(1);
      await w.answer("T-0001", "Answer:\nblue");
      expect((await w.run({ resume: true, go: true })).code).toBe(0);
      const given = w.briefs[2]?.split("\n").filter((l) => l.startsWith("{"));
      expect(
        given?.map((l) => (JSON.parse(l) as { answer: string }).answer),
      ).toEqual(["the site's", "blue"]);
      expect((await w.state()).cards[0]?.outcome?.kind).toBe("merged");
    });

    it("runs the answered card and the cards waiting on it, and leaves the unanswered one held", async () => {
      const child = card("T-0003").replace(
        "source: prompt",
        "source: prompt\ndepends_on: [T-0001]",
      );
      const inScope = (cwd: string) => commitFile(cwd, "a.ts", `${cwd}\n`);
      const w = await world(
        [
          () => "STOPPED: one?",
          () => "STOPPED: two?",
          (cwd) => {
            inScope(cwd);
            return "built";
          },
          (cwd) => {
            inScope(cwd);
            return "built";
          },
        ],
        { "T-0001": card("T-0001"), "T-0002": card("T-0002"), "T-0003": child },
      );
      await w.run({ go: true });
      await w.answer("T-0001", "Answer: yes");
      const dry = await w.run({ resume: true });
      expect(dry.code).toBe(0);
      expect(dry.out).toMatch(/T-0002: waiting for your answer/);
      expect(dry.out).toMatch(/T-0003 {2}low/);
      await w.run({ resume: true, go: true });
      expect((await w.state()).cards.map((c) => c.outcome)).toMatchObject([
        { kind: "merged" },
        { reason: "builder-question" },
        { kind: "merged" },
      ]);
      expect(await w.questions()).toContain("## T-0002 · builder-question");
    });
  },
);
