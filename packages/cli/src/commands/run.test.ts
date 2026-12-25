import { describe, expect, it } from "vitest";

import type { CardRunInput, GitResult } from "@arynbht/rachetari-runner";

import { parseCard, validateCard } from "@arynbht/rachetari-card";

import { fastCard, runFast } from "./fast.js";
import { card } from "./fixtures.js";
import { type RunEnv, type RunFlags, runRun } from "./run.js";

const REPO = "/r/app";
const ok: GitResult = { code: 0, stdout: "", stderr: "", timedOut: false };
const RJ = {
  version: 1,
  reviewBudget: { linesPerRun: 1500, cardsPerRun: 5, minutesPerDay: 45 },
  riskPaths: { auth: ["**/auth/**"] },
  // These tests drive the per-card seam; the judge-at-end path has its own tests.
  review: "per-card",
};

function setup(
  o: {
    files?: Record<string, string>;
    rj?: unknown;
    preflightOk?: boolean;
  } = {},
) {
  const mergedIds = new Set<string>();
  const files = new Map<string, string>(
    Object.entries({
      "/r/app/rachetari.json": JSON.stringify(o.rj ?? RJ),
      "/r/app/package.json": JSON.stringify({
        scripts: { lint: "eslint .", typecheck: "tsc" },
        devDependencies: { vitest: "3" },
      }),
      "/r/app/cards/T-0001.md": card("T-0001"),
      "/r/app/cards/T-0002.md": card("T-0002"),
      "/r/app/cards/T-0003.md": card("T-0003", "draft"),
      "/r/app/cards/TEMPLATE.md": "template",
      ...o.files,
    }),
  );
  const out: string[] = [];
  const err: string[] = [];
  const gitCalls: string[] = [];
  const procCalls: string[] = [];
  const ran: CardRunInput[] = [];
  const env: RunEnv = {
    fs: {
      exists: () => Promise.resolve(true),
      readText: (p) => {
        const t = files.get(norm(p));
        return t === undefined
          ? Promise.reject(new Error("ENOENT"))
          : Promise.resolve(t);
      },
      listDir: (p) =>
        Promise.resolve(
          [...files.keys()]
            .filter((f) => f.startsWith(`${norm(p)}/`))
            .map((f) => f.slice(norm(p).length + 1)),
        ),
    },
    git: {
      run: (a) => {
        gitCalls.push(a.join(" "));
        if (a[0] === "rev-parse")
          return Promise.resolve({ ...ok, stdout: "develop\n" });
        if (a[0] === "cat-file") return Promise.resolve({ ...ok, code: 1 });
        if (
          a[0] === "log" &&
          [...mergedIds].some((id) => a.join(" ").includes(`card/${id}(`))
        )
          return Promise.resolve({ ...ok, stdout: "abc\n" });
        return Promise.resolve(ok);
      },
    },
    proc: {
      run: (s) => {
        procCalls.push(s.bin);
        return Promise.resolve(ok);
      },
    },
    prs: { open: () => Promise.resolve({ ok: true, url: "u" }) },
    store: {
      writeAtomic: (p, t) => Promise.resolve(void files.set(norm(p), t)),
      readText: (p) => Promise.resolve(files.get(norm(p))),
    },
    os: {
      platform: "linux",
      homedir: () => "/h",
      cpuPercent: () => Promise.resolve(1),
      freeRamGb: () => 30,
    },
    env: {},
    now: () => 1000,
    platform: "linux",
    out: (t) => out.push(t),
    err: (t) => err.push(t),
    seams: {
      preflightFn: () =>
        Promise.resolve(
          o.preflightOk === false
            ? {
                ok: false,
                results: [
                  { id: "drive", status: "fail", reason: "E: is not mounted" },
                ],
              }
            : {
                ok: true,
                results: [{ id: "drive", status: "pass", reason: "fine" }],
              },
        ),
      runCardFn: (_d, i) => {
        ran.push(i);
        return Promise.resolve({
          cardId: i.cardId,
          outcome: { kind: "merged", sha: "m1" },
          agents: [],
          fixRounds: 0,
          startedAt: 0,
          endedAt: 1,
        });
      },
    },
  };
  const run = (flags: RunFlags = {}) => runRun(REPO, flags, env);
  return { env, run, out, err, gitCalls, procCalls, ran, files, mergedIds };
}
const norm = (p: string): string =>
  p.replaceAll("\\", "/").replace(/^[A-Za-z]:/, "");
const text = (t: string[]) => t.join("");

/** A git call that writes: anything but the read-only queries the plan makes. */
const changesSomething = (c: string) => !/^(log|cat-file|rev-parse) /.test(c);

describe("rachetari run, dry run", () => {
  it("prints the plan and runs nothing", async () => {
    const t = setup();
    expect(await t.run()).toBe(0);
    const o = text(t.out);
    expect(o).toContain("dry run");
    expect(o).toMatch(/T-0001\s+low\s+cards\/T-0001\.md/);
    expect(o).toContain("T-0002");
    expect(o).toContain("T-0003.md: not approved");
    expect(o).not.toContain("TEMPLATE");
    expect(o).toContain("--permission-mode acceptEdits");
    expect(o).toContain("preflight: every card can start");
    expect(t.ran).toEqual([]);
    expect(t.gitCalls.filter(changesSomething)).toEqual([]);
    expect(t.procCalls).toEqual([]);
    expect(t.files.has("/r/app/.rachetari/run.json")).toBe(false);
  });
  it("shows which cards a card waits for, and nothing when it waits for none (trial F43b)", async () => {
    const t = setup({
      files: {
        "/r/app/cards/T-0002.md": card("T-0002").replace(
          "source: prompt",
          "source: prompt\ndepends_on: [T-0054, T-0057]",
        ),
      },
    });
    expect(await t.run()).toBe(0);
    const lines = text(t.out)
      .split("\n")
      .filter((l) => l.includes("[src/a.ts]"));
    expect(lines).toEqual([
      "  T-0001  low  cards/T-0001.md  [src/a.ts]",
      "  T-0002  low  cards/T-0002.md  [src/a.ts]  after T-0054, T-0057",
    ]);
  });
  it("skips an approved card that is already merged into the base", async () => {
    const t = setup();
    t.mergedIds.add("T-0001");
    expect(await t.run()).toBe(0);
    expect(text(t.out)).toContain("T-0001.md: already merged into develop");
  });
  it("leaves out a card whose pull request is not merged yet, and refuses it by name", async () => {
    const t = setup();
    const git = t.env.git.run;
    t.env.git.run = (a, c) =>
      a.includes("refs/remotes/origin/card/T-0001")
        ? Promise.resolve({ ...ok, stdout: "abc\n" })
        : git(a, c);
    expect(await t.run({ go: true })).toBe(0);
    expect(t.ran.map((i) => i.cardId)).toEqual(["T-0002"]);
    expect(text(t.out)).toContain(
      "T-0001.md: card/T-0001 is on origin, waiting to be merged",
    );
    expect(await t.run({ cards: "T-0001" })).toBe(1);
    expect(text(t.err)).toContain("Merge its pull request, or delete");
  });
  it("says why there is nothing to run", async () => {
    const t = setup();
    t.mergedIds.add("T-0001").add("T-0002");
    expect(await t.run()).toBe(1);
    expect(text(t.err)).toContain(
      "no cards to run (T-0001.md: already merged into develop; T-0002.md: already merged",
    );
  });
  it("--json prints the plan as one object", async () => {
    const t = setup();
    expect(await t.run({ json: true })).toBe(0);
    const j = JSON.parse(text(t.out)) as { go: boolean; cards: unknown[] };
    expect(j.go).toBe(false);
    expect(j.cards).toHaveLength(2);
  });
  it("--cards picks and orders; an unknown id is an error", async () => {
    const t = setup();
    expect(await t.run({ cards: "T-0002,T-0001", json: true })).toBe(0);
    const j = JSON.parse(text(t.out)) as { cards: Array<{ cardId: string }> };
    expect(j.cards.map((c) => c.cardId)).toEqual(["T-0002", "T-0001"]);
    const u = setup();
    expect(await u.run({ cards: "T-0009" })).toBe(1);
    expect(text(u.err)).toContain("no card");
  });
  it("shows a failed preflight and exits 1", async () => {
    const t = setup({ preflightOk: false });
    expect(await t.run()).toBe(1);
    expect(text(t.out)).toContain("E: is not mounted");
    expect(text(t.out)).toContain("refusing to run");
  });
  it("a card-level preflight failure does not refuse the run; the loop holds that card", async () => {
    const t = setup();
    t.env.seams!.preflightFn = () =>
      Promise.resolve({
        ok: false,
        results: [{ id: "card", status: "fail", reason: "not approved" }],
      });
    expect(await t.run()).toBe(0);
    expect(text(t.out)).not.toContain("refusing to run");
    expect(text(t.out)).toContain("held or recovered by the run");
    expect(text(t.out).match(/not approved$/gm)).toEqual(["not approved"]);
    expect(text(t.out)).toContain("  every card  card: not approved");
  });
  it("rejects bad numbers and a missing rachetari.json", async () => {
    expect(await setup().run({ maxCards: "0" })).toBe(1);
    expect(await setup().run({ maxMinutes: "x" })).toBe(1);
    for (const lanes of ["0", "4", "1.5", "two"])
      expect(await setup().run({ lanes })).toBe(1);
    const t = setup();
    t.files.delete("/r/app/rachetari.json");
    expect(await t.run()).toBe(1);
    expect(text(t.err)).toContain("cannot read");
  });
  it("shows what checks every card, and refuses checks that can't work here", async () => {
    const shown = setup();
    await runRun("/r/app", {}, shown.env);
    expect(shown.out.join("")).toContain("lint: pnpm lint");

    const npm = JSON.stringify({ scripts: { lint: "eslint ." } });
    const s = setup({ files: { "/r/app/package.json": npm } });
    expect(await runRun("/r/app", { go: true }, s.env)).toBe(1);
    expect(s.err.join("")).toContain(
      "no command for the typecheck, tests check",
    );
    expect(s.ran).toHaveLength(0);

    const commands = { typecheck: [], tests: ["npm", "test"] };
    const set = setup({
      files: { "/r/app/package.json": npm },
      rj: { ...RJ, commands },
    });
    expect(await runRun("/r/app", {}, set.env)).toBe(0);
    expect(set.out.join("")).toContain("tests: npm test");
    expect(set.out.join("")).toContain("typecheck: skipped");
  });

  it("refuses a bypass permission mode in rachetari.json", async () => {
    const t = setup({
      rj: { ...RJ, agentPermissions: { mode: "bypassPermissions" } },
    });
    expect(await t.run({ go: true })).toBe(1);
    expect(text(t.err)).toContain("bypass");
    expect(t.ran).toEqual([]);
  });
});

describe("rachetari run, role files (trial F35, F40)", () => {
  const planWith = async (names: string[], flags: RunFlags = {}) => {
    const t = setup({
      files: Object.fromEntries(
        names.map((n) => [`/r/app/.claude/agents/${n}.md`, "role"]),
      ),
    });
    t.env.fs.exists = (p) => Promise.resolve(t.files.has(norm(p)));
    expect(await t.run(flags)).toBe(0);
    return text(t.out);
  };

  it("says nothing when both roles have the current file", async () => {
    const o = await planWith([
      "rachetari-builder",
      "rachetari-reviewer",
      "builder",
    ]);
    expect(o).not.toContain("role file");
  });
  it("names the old file a role falls back to, and the fix", async () => {
    const o = await planWith(["rachetari-reviewer", "builder"]);
    const lines = o.split("\n").filter((l) => l.includes(".claude/agents/"));
    expect(lines).toEqual([
      "  builder: uses the old .claude/agents/builder.md, which may be out of date; copy ~/.claude/skills/setup/templates/agents/builder.md to .claude/agents/rachetari-builder.md and commit it",
    ]);
  });
  it("says when a role has no file at all, and the fix", async () => {
    const o = await planWith(["rachetari-builder"]);
    const lines = o.split("\n").filter((l) => l.includes(".claude/agents/"));
    expect(lines).toEqual([
      "  reviewer: no role file, so its agent cannot start; copy ~/.claude/skills/setup/templates/agents/reviewer.md to .claude/agents/rachetari-reviewer.md and commit it",
    ]);
  });
  it("refuses to start when a role has no file at all (trial F46)", async () => {
    const t = setup({
      files: { "/r/app/.claude/agents/rachetari-builder.md": "role" },
    });
    t.env.fs.exists = (p) => Promise.resolve(t.files.has(norm(p)));
    expect(await t.run({ go: true })).toBe(1);
    expect(text(t.err)).toContain("no role file for the reviewer");
    expect(t.ran).toEqual([]);
  });
  it("--json carries the same lines", async () => {
    const j = JSON.parse(await planWith([], { json: true })) as {
      roleFiles: string[];
    };
    expect(j.roleFiles.map((l) => l.split(":")[0])).toEqual([
      "builder",
      "reviewer",
    ]);
  });
});

describe("rachetari run, deliver and review", () => {
  it("shows how cards are judged and delivered in the plan", async () => {
    const t = setup({ rj: { ...RJ, review: undefined, deliver: "pr" } });
    expect(await t.run()).toBe(0);
    expect(text(t.out)).toContain(
      "review: at the end (build and pre-check every card first); low cards: open a PR",
    );
  });
  it("refuses an unknown deliver or review value", async () => {
    const t = setup({ rj: { ...RJ, deliver: "ship" } });
    expect(await t.run({ go: true })).toBe(1);
    expect(text(t.err)).toContain('deliver must be "merge" or "pr"');
    expect(t.ran).toEqual([]);
  });
  it("refuses a budget.cardUsd that isn't dollars above 0 (refit 4.19)", async () => {
    const t = setup({ rj: { ...RJ, budget: { cardUsd: "5" } } });
    expect(await t.run({ go: true })).toBe(1);
    expect(text(t.err)).toContain(
      "budget.cardUsd must be a dollar amount above 0",
    );
    expect(t.ran).toEqual([]);
  });
  it("with review at the end, builds every card first and passes deliver: pr", async () => {
    const t = setup({ rj: { ...RJ, review: "end", deliver: "pr" } });
    const log: string[] = [];
    t.env.seams!.buildCardFn = (_d, i) => {
      log.push(`build ${i.cardId}`);
      return Promise.resolve({
        stage: "pre-checked",
        session: {
          cardId: i.cardId,
          deliver: () => Promise.reject(new Error("not used")),
          judgeAndDeliver: () => {
            log.push(`judge ${i.cardId} ${i.deliver}`);
            return Promise.resolve({
              cardId: i.cardId,
              outcome: { kind: "pr-opened", url: `u/${i.cardId}` },
              agents: [],
              fixRounds: 0,
              startedAt: 0,
              endedAt: 1,
            });
          },
        },
      });
    };
    expect(await t.run({ go: true })).toBe(0);
    expect(log).toEqual([
      "build T-0001",
      "build T-0002",
      "judge T-0001 pr",
      "judge T-0002 pr",
    ]);
  });
});

describe("rachetari run --go", () => {
  it("runs the cards, fetches origin/develop first, and saves state", async () => {
    const t = setup();
    expect(await t.run({ go: true })).toBe(0);
    expect(t.ran.map((i) => i.cardId)).toEqual(["T-0001", "T-0002"]);
    expect(t.ran[0]).toMatchObject({
      base: "develop",
      gate: "low",
      cardPath: "cards/T-0001.md",
      filesInScope: ["src/a.ts"],
    });
    expect(t.gitCalls.indexOf("fetch origin develop")).toBeGreaterThan(-1);
    expect(t.files.has("/r/app/.rachetari/run.json")).toBe(true);
    expect(t.files.get("/r/app/.rachetari/run-report.md")).toContain("T-0001");
    expect(text(t.out)).toContain("run complete");
  });
  it("passes rachetari.json agentPermissions to every card", async () => {
    const ap = {
      mode: "default",
      builder: { disallowedTools: ["Bash(rm:*)"] },
    };
    const t = setup({ rj: { ...RJ, agentPermissions: ap } });
    await t.run({ go: true, cards: "T-0001" });
    expect(t.ran[0]?.config.agentPermissions).toEqual(ap);
    expect(t.ran[0]?.config.riskPaths).toEqual(RJ.riskPaths);
  });
  it("refuses, runs nothing, when preflight fails", async () => {
    const t = setup({ preflightOk: false });
    expect(await t.run({ go: true })).toBe(1);
    expect(t.ran).toEqual([]);
    // To know which cards were merged on GitHub; it changes no branch of the owner's.
    expect(t.gitCalls.filter(changesSomething)).toEqual([
      "fetch --prune origin",
    ]);
  });
  it.each(["main", "staging", "feature/x"])(
    "refuses base %s with nothing run when it is not a local branch",
    async (base) => {
      const t = setup();
      const git = t.env.git.run;
      t.env.git.run = (a, c) =>
        a.join(" ") === `rev-parse --verify --quiet refs/heads/${base}`
          ? Promise.resolve({ ...ok, code: 1 })
          : git(a, c);
      expect(await t.run({ go: true, base })).toBe(1);
      expect(t.ran).toEqual([]);
      expect(t.gitCalls.filter(changesSomething)).toEqual([]);
      expect(text(t.err)).toContain(`no local branch ${base}`);
    },
  );
  it("accepts an existing base other than the integration branch, and every card opens a PR", async () => {
    const t = setup();
    expect(await t.run({ base: "main" })).toBe(0);
    expect(text(t.out)).toContain(
      "low cards: open a PR (main is not the integration branch develop, so every card opens a PR)",
    );
    expect(t.gitCalls).toContain("rev-parse --verify --quiet refs/heads/main");
    expect(await t.run({ go: true, base: "hotfix/login" })).toBe(0);
    expect(t.ran[0]?.base).toBe("hotfix/login");
    expect(t.gitCalls).not.toContain("fetch origin hotfix/login");
  });
  it("builds on rachetari.json integration by default (trunk-based: main)", async () => {
    const t = setup({ rj: { ...RJ, integration: "main" } });
    expect(await t.run({ go: true })).toBe(0);
    expect(t.ran[0]?.base).toBe("main");
    expect(t.ran[0]?.config.integration).toBe("main");
    // main is a release branch: cards open PRs into it, nothing merges locally (SCOPE.md).
    expect(text(t.out)).toContain(
      "main is a release branch, so every card opens a PR",
    );
  });
  it("refuses a bad integration, a bad --base and a bad agentEnv before anything runs", async () => {
    for (const [flags, rj, msg] of [
      [{}, { ...RJ, integration: "-x" }, "integration must be a branch name"],
      [{ base: "a b" }, RJ, "not a branch name"],
      [{}, { ...RJ, agentEnv: { pass: ["DB_*"] } }, "no wildcards"],
      [{}, { ...RJ, agentEnv: { pass: "DB" } }, "agentEnv.pass"],
    ] as const) {
      const t = setup({ rj });
      expect(await t.run({ go: true, ...flags })).toBe(1);
      expect(t.ran).toEqual([]);
      expect(text(t.err)).toContain(msg);
    }
  });
  it("passes rachetari.json agentEnv to every card", async () => {
    const t = setup({
      rj: { ...RJ, agentEnv: { pass: ["DATABASE_URL_TEST"] } },
    });
    await t.run({ go: true, cards: "T-0001" });
    expect(t.ran[0]?.config.agentEnv).toEqual({ pass: ["DATABASE_URL_TEST"] });
  });
  it("takes up to three cards at once, or as many as --lanes says", async () => {
    const lanesOf = (t: ReturnType<typeof setup>) =>
      (
        JSON.parse(t.files.get("/r/app/.rachetari/run.json") ?? "{}") as {
          lanes?: number;
        }
      ).lanes;
    const usual = setup();
    expect(await usual.run({ go: true })).toBe(0);
    expect(text(usual.out)).toContain("up to 3 cards at once");
    expect(lanesOf(usual)).toBe(3);
    const one = setup();
    expect(await one.run({ go: true, lanes: "1" })).toBe(0);
    expect(text(one.out)).toContain("lanes: one card at a time");
    expect(lanesOf(one)).toBe(1);
  });
  it("honours --max-cards", async () => {
    const t = setup();
    expect(await t.run({ go: true, maxCards: "1" })).toBe(0);
    expect(t.ran.map((i) => i.cardId)).toEqual(["T-0001"]);
    expect(text(t.out)).toContain("card-cap");
  });
  it("exits 2 when the run stops on a develop hold", async () => {
    const t = setup();
    const git = t.env.git.run;
    t.env.git.run = (a, c) =>
      a[0] === "fetch" ? Promise.resolve({ ...ok, code: 1 }) : git(a, c);
    expect(await t.run({ go: true })).toBe(2);
    expect(t.ran).toEqual([]);
    expect(text(t.out)).toContain("develop-hold");
  });
  it("refuses to start over a run that is still marked running", async () => {
    const t = setup({
      files: {
        "/r/app/.rachetari/run.json": JSON.stringify({
          v: 1,
          runId: "x",
          startedAt: 0,
          status: "running",
          usage: { cards: 0, reviewableLines: 0 },
          cards: [],
        }),
      },
    });
    expect(await t.run({ go: true })).toBe(1);
    expect(text(t.err)).toContain("--resume");
    expect(t.ran).toEqual([]);
  });
});

describe("rachetari run --resume", () => {
  const state = (pending: string[]) =>
    JSON.stringify({
      v: 1,
      runId: "x",
      startedAt: 0,
      status: "stopped",
      stopReason: "card-cap",
      usage: { cards: 1, reviewableLines: 3 },
      cards: [
        {
          card: {
            cardId: "T-0001",
            cardPath: "cards/T-0001.md",
            cardText: card("T-0001"),
            filesInScope: ["src/a.ts"],
            gate: "low",
          },
          status: "done",
          step: "done",
          outcome: { kind: "merged", sha: "m0" },
        },
        ...pending.map((id) => ({
          card: {
            cardId: id,
            cardPath: `cards/${id}.md`,
            cardText: card(id),
            filesInScope: ["src/a.ts"],
            gate: "low",
          },
          status: "pending",
        })),
      ],
    });
  it("errors without a saved state", async () => {
    const t = setup();
    expect(await t.run({ resume: true, go: true })).toBe(1);
    expect(text(t.err)).toContain("no usable");
  });
  it("continues with the unfinished cards only", async () => {
    const t = setup({
      files: { "/r/app/.rachetari/run.json": state(["T-0002"]) },
    });
    expect(await t.run({ resume: true, go: true })).toBe(0);
    expect(t.ran.map((i) => i.cardId)).toEqual(["T-0002"]);
  });
  it("keeps the run's own lanes, unless --lanes says otherwise", async () => {
    const saved = state(["T-0002"]).replace('"v":1', '"v":1,"lanes":2');
    const t = setup({ files: { "/r/app/.rachetari/run.json": saved } });
    expect(await t.run({ resume: true })).toBe(0);
    expect(text(t.out)).toContain("up to 2 cards at once");
    expect(await t.run({ resume: true, lanes: "1" })).toBe(0);
    expect(text(t.out)).toContain("lanes: one card at a time");
    expect(await t.run({ resume: true, go: true })).toBe(0);
    expect(t.files.get("/r/app/.rachetari/run.json")).toMatch(/"lanes": 2/);
  });
  it("refuses while the runner it would resume is alive, and clears its own record at the end (F45)", async () => {
    const PROCS = "/r/app/.rachetari/run-procs.json";
    const t = setup({
      files: {
        "/r/app/.rachetari/run.json": state(["T-0002"]),
        [PROCS]: JSON.stringify({
          v: 1,
          runner: { pid: 77, at: 0 },
          children: [],
        }),
      },
    });
    let live = [{ pid: 77, ppid: 1, cmd: "node", startedAt: 0 }];
    t.env.procs = {
      processes: () => Promise.resolve(live),
      listeners: () => Promise.resolve([]),
      killTree: () => Promise.reject(new Error("nothing to stop")),
    };
    expect(await t.run({ resume: true, go: true })).toBe(1);
    expect(text(t.err)).toContain("a run is already going here (pid 77)");
    expect(t.ran).toEqual([]);

    live = [{ pid: 1, ppid: 0, cmd: "init", startedAt: 0 }];
    expect(await t.run({ resume: true, go: true })).toBe(0);
    expect(t.ran.map((i) => i.cardId)).toEqual(["T-0002"]);
    expect(JSON.parse(t.files.get(PROCS)!)).toEqual({ v: 1, children: [] });
  });
  it("dry run of a resume shows the plan and runs nothing", async () => {
    const t = setup({
      files: { "/r/app/.rachetari/run.json": state(["T-0002"]) },
    });
    expect(await t.run({ resume: true })).toBe(0);
    expect(text(t.out)).toContain("resuming");
    expect(t.ran).toEqual([]);
  });
});

describe("rachetari fast (the fast lane)", () => {
  it("writes a valid, approved low card with the request as its title", () => {
    const c = fastCard(
      "T-0042",
      "fix the typo in the footer",
      [],
      new Date(Date.UTC(2026, 11, 21, 9, 5, 7)),
    );
    expect(c).toMatchObject({
      cardId: "T-0042",
      cardPath: "cards/T-0042.md",
      filesInScope: ["**"],
      gate: "low",
      fast: true,
    });
    const r = validateCard(parseCard(c.cardText));
    expect(r.errors).toEqual([]);
    expect(r.ok && r.approved).toBe(true);
    expect(c.cardText).toContain("# T-0042 · fix the typo in the footer");
  });

  it("cuts a long title between words and keeps the whole request as the criterion (trial F37)", () => {
    const request =
      "make the workout summary card show total volume in kilograms and round it to one decimal place";
    const { cardText } = fastCard("T-0042", request, [], new Date(0));
    const { criteria } = parseCard(cardText);
    expect(cardText).toContain(
      "# T-0042 · make the workout summary card show total volume in kilograms and round\n",
    );
    expect(criteria.map((c) => c.text)).toEqual([request]);
  });
  it("stays valid when the request names a tag, which a bare <...> criterion would not", () => {
    const { cardText } = fastCard(
      "T-0042",
      "make the page heading on the settings screen for the workout plan use the <Header> component, not `<h1>`",
      [],
      new Date(0),
    );
    const r = validateCard(parseCard(cardText));
    expect(r.errors).toEqual([]);
    expect(r.card.criteria[0]?.text).toContain(
      "use the `<Header>` component, not `<h1>`",
    );
  });
  it("cuts a single word longer than the title limit", () => {
    const { cardText } = fastCard("T-0042", "x".repeat(90), [], new Date(0));
    expect(cardText).toContain(`# T-0042 · ${"x".repeat(72)}\n`);
  });

  it("plans only the fast card, ignoring cards/, and runs it with --go", async () => {
    const t = setup();
    expect(
      await runFast(
        REPO,
        "fix the footer typo",
        { files: "src/footer.tsx" },
        t.env,
      ),
    ).toBe(0);
    // cards/ holds T-0001 to T-0003, so the fast card is T-0004, and only it is planned.
    expect(text(t.out)).toContain("T-0004");
    expect(text(t.out)).not.toContain("T-0001.md");
    expect(t.ran).toEqual([]);
    expect(
      await runFast(REPO, "fix the footer typo", { go: true }, t.env),
    ).toBe(0);
    expect(
      t.ran.map((i) => i.fast?.cardText.includes("fix the footer typo")),
    ).toEqual([true]);
  });

  it("passes on a reviewer model only when the owner chose it, so a small diff can get the lighter one", async () => {
    const reviewerFor = async (reviewer: object, userOwned?: string[]) => {
      const builder = { model: "sonnet", effort: "medium" };
      const rj = {
        ...RJ,
        models: { budget: "medium", roles: { builder, reviewer } },
        ...(userOwned ? { userOwned } : {}),
      };
      const t = setup({ rj });
      await runFast(REPO, "fix the footer typo", { go: true }, t.env);
      expect(t.ran[0]?.config.models?.roles?.builder).toEqual(builder);
      return t.ran[0]?.config.models?.roles?.reviewer;
    };
    const kitDefault = { model: "opus", effort: "high" };
    expect(await reviewerFor(kitDefault)).toBeUndefined();
    expect(await reviewerFor(kitDefault, ["models.roles.reviewer"])).toEqual(
      kitDefault,
    );
    const own = { model: "opus", effort: "medium" };
    expect(await reviewerFor(own)).toEqual(own);
  });

  it("refuses an empty request and more files than the fast lane takes", async () => {
    const t = setup();
    expect(await runFast(REPO, "  ", {}, t.env)).toBe(1);
    expect(await runFast(REPO, "x", { files: "a,b,c" }, t.env)).toBe(1);
    expect(text(t.err)).toContain("past the fast lane");
    expect(t.ran).toEqual([]);
  });
});

describe("rachetari run notifies (refit 4.20)", () => {
  it("hands every event to the notifier and flushes it before the summary", async () => {
    const t = setup();
    const seen: string[] = [];
    let flushed = false;
    t.env.notifier = {
      event: (e) => seen.push(e.type),
      flush: () => {
        flushed = true;
        return Promise.resolve();
      },
    };
    expect(await t.run({ go: true })).toBe(0);
    expect(seen).toContain("run-stopped");
    expect(flushed).toBe(true);
  });
});
