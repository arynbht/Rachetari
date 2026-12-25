// Three cards at once on real git and real files; only `claude` and the check commands
// are faked, and a builder waits for the others to have started.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { ProcessSpec, RunState } from "@arynbht/rachetari-runner";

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
const put = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const laneCard = (id: string, scope: string, dependsOn?: string) =>
  card(id)
    .replace("- `src/a.ts`", `- \`${scope}\``)
    .replace(
      "source: prompt",
      `source: prompt${dependsOn ? `\ndepends_on: [${dependsOn}]` : ""}`,
    );

/** Long enough for three worktrees on a loaded machine; one lane would only be slow. */
const OTHERS_MS = 20_000;

async function world(cards: Record<string, string>, review?: "per-card") {
  const root = await mkdtemp(join(tmpdir(), "rachetari-lanes-"));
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
  put(
    join(repo, "rachetari.json"),
    JSON.stringify({
      version: 1,
      riskPaths: {},
      ...(review ? { review } : {}),
      commands: {
        lint: ["pnpm", "lint"],
        typecheck: ["pnpm", "typecheck"],
        tests: ["pnpm", "test"],
      },
    }),
  );
  put(join(repo, ".gitignore"), ".rachetari/\n");
  for (const role of ["builder", "reviewer"])
    put(join(repo, `.claude/agents/rachetari-${role}.md`), "Role rules.\n");
  put(join(repo, "cards/TEMPLATE.md"), "template\n");
  for (const [id, text] of Object.entries(cards))
    put(join(repo, `cards/${id}.md`), text);
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "base");
  git(repo, "remote", "add", "origin", join(root, "origin.git"));
  git(repo, "push", "-q", "origin", "develop");

  const builds: Array<{ id: string; from: number; to: number }> = [];
  const out: string[] = [];
  /** While set, an agent never answers: the run it belongs to is as good as killed. */
  const hang = { on: false };
  /** A builder ends once this many have started, so side by side doesn't hang on speed. */
  const started = { atLeast: 3 };
  const agent = async (s: ProcessSpec): Promise<string> => {
    if (s.input?.includes("Commit to review"))
      return JSON.stringify({ approved: true, findings: [] });
    const id = basename(s.cwd);
    const build = { id, from: Date.now(), to: Infinity };
    builds.push(build);
    const scope = /- `(src\/[^`]+)`/.exec(cards[id] ?? "")?.[1] ?? "";
    put(join(s.cwd, scope), `${id}\n`);
    if (hang.on) return new Promise<string>(() => undefined);
    while (
      builds.length < started.atLeast &&
      Date.now() - build.from < OTHERS_MS
    )
      await new Promise((r) => setTimeout(r, 20));
    git(s.cwd, "add", "-A");
    git(s.cwd, "commit", "-qm", `build ${id}`);
    build.to = Date.now();
    return "built";
  };
  const env: RunEnv = {
    ...createRealRunEnv(),
    proc: {
      run: async (s) => ({
        code: 0,
        stderr: "",
        timedOut: false,
        stdout:
          s.bin === "claude"
            ? JSON.stringify({
                type: "result",
                subtype: "success",
                is_error: false,
                result: await agent(s),
                num_turns: 1,
                total_cost_usd: 0.25,
                usage: {},
              })
            : "",
      }),
    },
    out: (t) => out.push(t),
    err: (t) => out.push(t),
    seams: { preflightFn: () => Promise.resolve({ ok: true, results: [] }) },
  };
  delete env.procs;
  return {
    repo,
    builds,
    hang,
    started,
    run: async (flags: RunFlags = {}) => {
      const code = await runRun(repo, { go: true, ...flags }, env);
      return { code, out: out.join("") };
    },
    state: async () =>
      JSON.parse(
        await readFile(join(repo, ".rachetari", "run.json"), "utf8"),
      ) as RunState,
    files: (ref: string) =>
      git(repo, "ls-tree", "-r", "--name-only", ref, "src/").split("\n"),
    build: (id: string) => builds.findLast((b) => b.id === id)!,
  };
}

const together = (a: { from: number; to: number }, b: typeof a) =>
  a.from < b.to && b.from < a.to;

describe(
  "rachetari run with three lanes, on real git",
  { timeout: 90_000 },
  () => {
    it.each([undefined, "per-card"] as const)(
      "builds independent cards together and merges each, one after another (review: %s)",
      async (review) => {
        const w = await world(
          {
            "T-0001": laneCard("T-0001", "src/one.ts"),
            "T-0002": laneCard("T-0002", "src/two.ts"),
            "T-0003": laneCard("T-0003", "src/three.ts"),
            "T-0004": laneCard("T-0004", "src/four.ts", "T-0001"),
          },
          review,
        );
        const r = await w.run();
        expect(r.code, r.out).toBe(0);

        const [one, two, three, four] = ["1", "2", "3", "4"].map((n) =>
          w.build(`T-000${n}`),
        );
        expect(together(one!, two!)).toBe(true);
        expect(together(two!, three!)).toBe(true);
        expect(together(one!, three!)).toBe(true);
        expect(four!.from).toBeGreaterThanOrEqual(one!.to);

        const s = await w.state();
        expect(s.cards.map((c) => c.outcome?.kind)).toEqual(
          Array.from({ length: 4 }, () => "merged"),
        );
        expect(s.cards.map((c) => c.cleanup?.status)).toEqual(
          Array.from({ length: 4 }, () => "cleaned"),
        );
        const all = ["src/four.ts", "src/one.ts", "src/three.ts", "src/two.ts"];
        expect(w.files("develop")).toEqual(all);
        expect(git(w.repo, "rev-parse", "origin/develop")).toBe(
          git(w.repo, "rev-parse", "develop"),
        );
        // One merge a card on the base's own line, none inside another.
        const line = git(w.repo, "log", "--first-parent", "--format=%p", "-4");
        expect(line.split("\n").map((p) => p.split(" ").length)).toEqual([
          2, 2, 2, 2,
        ]);
        expect(git(w.repo, "worktree", "list").split("\n")).toHaveLength(1);
        expect(git(w.repo, "branch", "--list", "card/*")).toBe("");
        expect(git(w.repo, "status", "--porcelain")).toBe("");
      },
    );

    it("a run killed with three cards going resumes all three", async () => {
      const w = await world({
        "T-0001": laneCard("T-0001", "src/one.ts"),
        "T-0002": laneCard("T-0002", "src/two.ts"),
        "T-0003": laneCard("T-0003", "src/three.ts"),
      });
      w.hang.on = true;
      void w.run();
      await expect
        .poll(() => w.builds.length, { timeout: 30_000, interval: 50 })
        .toBe(3);
      expect((await w.state()).cards.map((c) => c.status)).toEqual([
        "running",
        "running",
        "running",
      ]);
      expect(git(w.repo, "worktree", "list").split("\n")).toHaveLength(4);

      w.hang.on = false;
      w.started.atLeast = 6;
      const r = await w.run({ resume: true });
      expect(r.code, r.out).toBe(0);
      expect(w.builds).toHaveLength(6);
      expect(together(w.build("T-0001"), w.build("T-0003"))).toBe(true);
      expect((await w.state()).cards.map((c) => c.outcome?.kind)).toEqual([
        "merged",
        "merged",
        "merged",
      ]);
      expect(w.files("origin/develop")).toEqual([
        "src/one.ts",
        "src/three.ts",
        "src/two.ts",
      ]);
      expect(git(w.repo, "worktree", "list").split("\n")).toHaveLength(1);
    });
  },
);
