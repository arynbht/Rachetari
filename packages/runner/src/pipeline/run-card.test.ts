import { describe, expect, it } from "vitest";

import {
  baseMoved,
  claudeJson,
  fakeGit,
  type GitRule,
  fakePipelineDeps,
  fakeProc,
  ok,
} from "./fakes.js";
import { runCard } from "./run-card.js";
import type { CardRunInput, ProcessSpec } from "./types.js";

const input: CardRunInput = {
  repoPath: "/r/app",
  cardId: "c1",
  cardPath: "CARD.md",
  filesInScope: ["src/"],
  gate: "low",
  platform: "linux",
  config: { riskPaths: { dependencies: ["**/package.json"] } },
};
const approve = JSON.stringify({ approved: true, findings: [] });
const reject = JSON.stringify({
  approved: false,
  findings: [
    {
      severity: "blocking",
      where: "src/a.ts:1",
      evidence: "vitest a fails",
      text: "bug",
    },
  ],
});

type Rule = GitRule;
const gitRules = (diff = "M\tsrc/a.ts", extra: Rule[] = []): Rule[] => [
  ...extra,
  [(a) => a[0] === "diff", ok(diff)],
  [(a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref", ok("develop\n")],
  [(a) => a[0] === "rev-parse", ok("sha1\n")],
];
const isReviewer = (s: ProcessSpec) =>
  s.input?.includes("Commit to review") === true;

function scenario(opts: {
  git?: Rule[];
  checkFails?: number[]; // 1-based indices of check command runs that fail
  reviewer?: string;
  claude?: (s: ProcessSpec) => Partial<ReturnType<typeof ok>> | undefined;
  inp?: Partial<CardRunInput>;
}) {
  const { git, calls } = fakeGit(opts.git ?? gitRules());
  let checkN = 0;
  const { proc, specs } = fakeProc((s) => {
    if (s.bin === "claude") {
      const custom = opts.claude?.(s);
      if (custom) return custom;
      return {
        stdout: claudeJson({
          result: isReviewer(s) ? (opts.reviewer ?? approve) : "built",
        }),
      };
    }
    checkN += 1;
    return opts.checkFails?.includes(checkN)
      ? { code: 1, stdout: `FAIL check ${checkN}` }
      : {};
  });
  const run = () =>
    runCard(fakePipelineDeps(git, proc), { ...input, ...opts.inp });
  return { run, calls, specs };
}
const sub = (calls: Array<{ args: string[] }>, name: string) =>
  calls.filter((c) => c.args[0] === name);

describe("runCard", () => {
  it("low card: build, check, review, integrate, merge --no-ff, push", async () => {
    const s = scenario({});
    const r = await s.run();
    expect(r.outcome).toEqual({ kind: "merged", sha: "sha1" });
    expect(r.agents.map((a) => a.role)).toEqual(["builder", "reviewer"]);
    expect(r.agents.reduce((n, a) => n + a.costUsd, 0)).toBeCloseTo(0.5);
    expect(r.fixRounds).toBe(0);
    const merge = s.calls.find((c) => c.args.includes("--no-ff"));
    expect(merge?.cwd).toBe("/r/app");
    expect(
      s.calls.some((c) => c.args.join(" ") === "push origin develop"),
    ).toBe(true);
    // The base had not moved, so the checks after the build stand.
    expect(s.specs.filter((x) => x.bin !== "claude")).toHaveLength(3);
  });

  it("creates the worktree from develop at the sibling path", async () => {
    const s = scenario({});
    await s.run();
    const wt = s.calls.find((c) => c.args[0] === "worktree");
    expect(wt?.args.slice(0, 3)).toEqual(["worktree", "add", "-b"]);
    expect(wt?.args[3]).toBe("card/c1");
    expect(wt?.args[4]?.split("\\").join("/").endsWith("/r/app.wt/c1")).toBe(
      true,
    );
    expect(wt?.args[5]).toBe("develop");
  });

  it("gives the agents ids and paths only", async () => {
    const s = scenario({});
    await s.run();
    const brief = s.specs.find((x) => x.bin === "claude")?.input ?? "";
    expect(brief).toContain("Card: CARD.md");
    expect(brief).not.toContain("Role rules");
  });

  it("lists the check commands in the brief, so role files need not name them (F28)", async () => {
    const s = scenario({});
    await s.run();
    const brief = s.specs.find((x) => x.bin === "claude")?.input ?? "";
    expect(brief).toContain("Checks the runner runs after you.");
    expect(brief).toMatch(/lint: pnpm(\.cmd)? lint/);
    // The reviewer is told they passed, so it doesn't run them a third time.
    expect(s.specs.find(isReviewer)?.input).toContain(
      "The runner ran these on this commit and they passed.",
    );
  });

  it("a failed check gets one fix round by a fresh builder with the failure tail", async () => {
    const s = scenario({ checkFails: [1] });
    const r = await s.run();
    expect(r.outcome.kind).toBe("merged");
    expect(r.fixRounds).toBe(1);
    expect(r.agents.map((a) => a.role)).toEqual([
      "builder",
      "builder",
      "reviewer",
    ]);
    const fix = s.specs.filter((x) => x.bin === "claude")[1];
    expect(fix?.input).toContain("Fix round");
    expect(fix?.input).toContain("FAIL check 1");
  });

  it("a second failure holds the card", async () => {
    const s = scenario({ checkFails: [1, 4] });
    const r = await s.run();
    expect(r.outcome).toMatchObject({
      kind: "held",
      reason: "checks-failed-twice",
    });
    expect(r.agents).toHaveLength(2);
  });

  it("stop-and-ask diffs hold at once, with no fix round", async () => {
    const s = scenario({ git: gitRules("M\tpackage.json") });
    const r = await s.run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "stop-and-ask" });
    expect(r.fixRounds).toBe(0);
    expect(r.agents).toHaveLength(1);
  });

  it("a usage-limit error stops the run and does not retry", async () => {
    const s = scenario({
      claude: () => ({
        stdout: claudeJson({ is_error: true, result: "usage limit reached" }),
        code: 1,
      }),
    });
    const r = await s.run();
    expect(r.outcome).toMatchObject({ kind: "stopped", reason: "usage-limit" });
    expect(s.specs.filter((x) => x.bin === "claude")).toHaveLength(1);
  });

  it("a proven blocking finding holds; the reviewer sha is the runner's", async () => {
    const s = scenario({ reviewer: reject });
    const r = await s.run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "review-blocked" });
    expect(s.specs.find(isReviewer)?.input).toContain("Commit to review: sha1");
  });

  it("an unproven blocking finding is a note and the card goes on", async () => {
    const weak = JSON.stringify({
      approved: false,
      findings: [{ severity: "blocking", text: "meh" }],
    });
    const r = await scenario({ reviewer: weak }).run();
    expect(r.outcome.kind).toBe("merged");
  });

  it("holds when the reviewer's answer is unreadable or the branch moved", async () => {
    expect((await scenario({ reviewer: "fine" }).run()).outcome).toMatchObject({
      reason: "review-unusable",
    });
    let n = 0;
    const moved = scenario({
      git: gitRules("M\tsrc/a.ts", [
        [
          (a) => a[0] === "rev-parse" && a[1] === "HEAD",
          () => ({ stdout: `sha${(n += 1)}\n` }),
        ],
      ]),
    });
    expect((await moved.run()).outcome).toMatchObject({
      reason: "head-moved-during-review",
    });
  });

  it("a merge conflict aborts the merge and holds", async () => {
    const s = scenario({
      git: gitRules("M\tsrc/a.ts", [
        [
          (a) => a[0] === "merge" && a[1] === "--no-edit",
          { code: 1, stdout: "CONFLICT" },
        ],
      ]),
    });
    const r = await s.run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "merge-conflict" });
    expect(sub(s.calls, "merge").some((c) => c.args[1] === "--abort")).toBe(
      true,
    );
    expect(s.calls.some((c) => c.args[0] === "push")).toBe(false);
  });

  it("holds when the checks fail after integration", async () => {
    const r = await scenario({
      git: gitRules("M\tsrc/a.ts", baseMoved()),
      checkFails: [4],
    }).run();
    expect(r.outcome).toMatchObject({
      kind: "held",
      reason: "integration-checks-failed",
    });
  });

  it("needs-you card: pushes the card branch and opens a PR, never merges", async () => {
    const s = scenario({ inp: { gate: "needs-you" } });
    const r = await s.run();
    expect(r.outcome).toEqual({
      kind: "pr-opened",
      url: "https://example.test/pr/1",
    });
    expect(s.calls.some((c) => c.args.includes("--no-ff"))).toBe(false);
    expect(
      s.calls.filter((c) => c.args[0] === "push").map((c) => c.args.join(" ")),
    ).toEqual(["push -u origin card/c1"]);
  });

  it("a migration the card names: no stop, delivered as a PR that names it", async () => {
    const bodies: string[] = [];
    const { git } = fakeGit(gitRules("A\tdb/migrations/002.sql"));
    const { proc } = fakeProc((x) =>
      x.bin === "claude"
        ? { stdout: claudeJson({ result: isReviewer(x) ? approve : "built" }) }
        : {},
    );
    const r = await runCard(
      fakePipelineDeps(git, proc, {
        prs: {
          open: (a) => {
            bodies.push(a.body);
            return Promise.resolve({ ok: true as const, url: "u" });
          },
        },
      }),
      {
        ...input,
        filesInScope: ["db/migrations/002.sql"],
        config: { riskPaths: { migrations: ["**/migrations/**"] } },
      },
    );
    expect(r.outcome).toEqual({ kind: "pr-opened", url: "u" });
    expect(bodies[0]).toContain("- migration: db/migrations/002.sql");
  });

  it("opens a PR on a protected base and holds when develop is not checked out", async () => {
    const m = scenario({ inp: { base: "main" } });
    const a = await m.run();
    expect(a.outcome).toMatchObject({ kind: "pr-opened" });
    expect(m.calls.some((c) => c.args.includes("--no-ff"))).toBe(false);
    expect(
      m.calls.filter((c) => c.args[0] === "push").map((c) => c.args.join(" ")),
    ).toEqual(["push -u origin card/c1"]);
    const s = scenario({
      git: [[(a) => a[1] === "--abbrev-ref", ok("feature\n")], ...gitRules()],
    });
    expect((await s.run()).outcome).toMatchObject({
      reason: "develop-not-checked-out",
    });
    expect(s.calls.some((c) => c.args[0] === "push")).toBe(false);
  });

  it("holds when the worktree cannot be made", async () => {
    const s = scenario({
      git: [[(a) => a[0] === "worktree", { code: 128, stderr: "exists" }]],
    });
    const r = await s.run();
    expect(r.outcome).toMatchObject({ reason: "worktree-failed" });
    expect(r.agents).toHaveLength(0);
  });

  it("commits what the builder left uncommitted", async () => {
    const s = scenario({
      git: gitRules("M\tsrc/a.ts", [
        [(a) => a[0] === "status", { stdout: " M src/a.ts" }],
      ]),
    });
    await s.run();
    expect(sub(s.calls, "commit").length).toBeGreaterThan(0);
  });
});

describe("runCard outcome classes (dinner test)", () => {
  it("a review block gets one fix round by a fresh builder with the findings, then a fresh review", async () => {
    let reviews = 0;
    const s = scenario({
      claude: (x) =>
        isReviewer(x)
          ? {
              stdout: claudeJson({
                result: (reviews += 1) === 1 ? reject : approve,
              }),
            }
          : undefined,
    });
    const r = await s.run();
    expect(r.outcome.kind).toBe("merged");
    expect(r.fixRounds).toBe(1);
    expect(r.fixRoundKinds).toEqual(["review"]);
    expect(r.agents.map((a) => a.role)).toEqual([
      "builder",
      "reviewer",
      "builder",
      "reviewer",
    ]);
    const fix = s.specs.filter((x) => x.bin === "claude")[2]?.input ?? "";
    expect(fix).toContain("Fix round (review)");
    expect(fix).toContain("src/a.ts:1: bug (vitest a fails)");
  });

  it("a second review block holds the card", async () => {
    const s = scenario({ reviewer: reject });
    const r = await s.run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "review-blocked" });
    expect(r.fixRoundKinds).toEqual(["review"]);
    expect(r.agents.filter((a) => a.role === "reviewer")).toHaveLength(2);
  });

  it("a check fix round and a review fix round are separate, one each", async () => {
    let reviews = 0;
    const s = scenario({
      checkFails: [1],
      claude: (x) =>
        isReviewer(x)
          ? {
              stdout: claudeJson({
                result: (reviews += 1) === 1 ? reject : approve,
              }),
            }
          : undefined,
    });
    const r = await s.run();
    expect(r.outcome.kind).toBe("merged");
    expect(r.fixRoundKinds).toEqual(["check", "review"]);
  });

  it("a file outside Files in scope holds at once, naming the path, with no fix round", async () => {
    const s = scenario({ git: gitRules("M\tsrc/a.ts\nM\tdocs/other.md") });
    const r = await s.run();
    expect(r.outcome).toEqual({
      kind: "held",
      reason: "out-of-scope",
      detail: "outside Files in scope: docs/other.md",
    });
    expect(r.agents).toHaveLength(1);
  });

  it("evidence and screenshot folders are always in scope", async () => {
    const s = scenario({
      git: gitRules(
        "M\tsrc/a.ts\nA\tdocs/ui-shots/c1/today-after.png\nA\te2e/screenshots/x.png",
      ),
    });
    expect((await s.run()).outcome.kind).toBe("merged");
  });

  it("non-blocking findings never hold; they go in the PR body as notes", async () => {
    const withNote = JSON.stringify({
      approved: true,
      findings: [
        {
          severity: "note",
          where: "src/a.ts:3",
          text: "name could be clearer",
        },
      ],
    });
    const { git } = fakeGit(gitRules());
    const { proc } = fakeProc((x) =>
      x.bin === "claude"
        ? { stdout: claudeJson({ result: isReviewer(x) ? withNote : "built" }) }
        : {},
    );
    const bodies: string[] = [];
    const r = await runCard(
      fakePipelineDeps(git, proc, {
        prs: {
          open: (a) => {
            bodies.push(a.body);
            return Promise.resolve({ ok: true as const, url: "u" });
          },
        },
      }),
      { ...input, gate: "needs-you" },
    );
    expect(r.outcome).toEqual({ kind: "pr-opened", url: "u" });
    expect(r.notes).toEqual(["src/a.ts:3: name could be clearer"]);
    expect(bodies[0]).toContain("Notes from review (not blocking):");
    expect(bodies[0]).toContain("- src/a.ts:3: name could be clearer");
  });
});

describe("runCard builder questions", () => {
  it("a builder that stops to ask holds the card as a question, before checks or review", async () => {
    const s = scenario({
      claude: (x) =>
        isReviewer(x)
          ? undefined
          : {
              stdout: claudeJson({
                result:
                  "A1 UNTESTED\nSTOPPED: the card needs date-fns, a new dependency",
              }),
            },
    });
    const r = await s.run();
    expect(r.outcome).toMatchObject({
      kind: "held",
      reason: "builder-question",
    });
    expect((r.outcome as { detail: string }).detail).toContain(
      "the card needs date-fns, a new dependency",
    );
    expect(r.agents.map((a) => a.role)).toEqual(["builder"]);
    expect(s.specs.filter((x) => x.bin !== "claude")).toHaveLength(0);
  });
});

describe("runCard budget.cardUsd (refit 4.19)", () => {
  const withBudget = (cardUsd: number, spentUsd?: number) =>
    scenario({
      inp: {
        config: { ...input.config, budget: { cardUsd } },
        ...(spentUsd !== undefined ? { spentUsd } : {}),
      },
    });

  it("holds before the review when the builder alone passes the budget", async () => {
    const s = withBudget(0.2);
    const r = await s.run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "over-budget" });
    expect(r.agents.map((a) => a.role)).toEqual(["builder"]);
    expect(s.calls.some((c) => c.args.includes("--no-ff"))).toBe(false);
  });

  it("holds after the review when builder and reviewer together pass it", async () => {
    const r = await withBudget(0.3).run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "over-budget" });
    expect(r.agents.map((a) => a.role)).toEqual(["builder", "reviewer"]);
  });

  it("counts what the card already spent in this run", async () => {
    const r = await withBudget(0.3, 0.1).run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "over-budget" });
    expect(r.agents.map((a) => a.role)).toEqual(["builder"]);
  });

  const capOf = (s: ReturnType<typeof scenario>, agent: number) => {
    const args = s.specs.filter((x) => x.bin === "claude")[agent]?.args ?? [];
    return args[args.indexOf("--max-budget-usd") + 1];
  };

  it("gives each agent what is left of the budget as its own spending cap", async () => {
    const s = withBudget(1, 0.25);
    await s.run();
    expect([capOf(s, 0), capOf(s, 1)]).toEqual(["0.75", "0.50"]);
  });

  it("holds as over-budget, not as a failure, when the cap stops the builder", async () => {
    const s = scenario({
      inp: { config: { ...input.config, budget: { cardUsd: 0.2 } } },
      claude: () => ({
        stdout: claudeJson({
          subtype: "error_max_budget_usd",
          is_error: true,
          result: "",
          total_cost_usd: 0.21,
        }),
        code: 1,
      }),
    });
    const r = await s.run();
    expect(r.outcome).toMatchObject({ kind: "held", reason: "over-budget" });
    expect((r.outcome as { detail: string }).detail).toContain(
      "stopped before it finished",
    );
  });

  it("sets no cap without a budget", async () => {
    const s = scenario({});
    await s.run();
    expect(s.specs[0]?.args).not.toContain("--max-budget-usd");
  });

  it("merges as usual within the budget", async () => {
    const r = await withBudget(1).run();
    expect(r.outcome).toEqual({ kind: "merged", sha: "sha1" });
  });
});

describe("runCard on a fast-lane card, and a review sized to the diff", () => {
  const numstat = (text: string): Rule => [
    (a) => a[0] === "diff" && a[1] === "--numstat",
    ok(text),
  ];
  const fastScenario = (stat: string) => {
    const { git, calls } = fakeGit(gitRules("M\tsrc/a.ts", [numstat(stat)]));
    const { proc, specs } = fakeProc((s) =>
      s.bin === "claude"
        ? { stdout: claudeJson({ result: isReviewer(s) ? approve : "built" }) }
        : {},
    );
    const written: string[] = [];
    const deps = fakePipelineDeps(git, proc);
    deps.fs = {
      ...deps.fs,
      writeText: (p) => {
        written.push(p);
        return Promise.resolve();
      },
    };
    const run = () =>
      runCard(deps, {
        ...input,
        cardId: "F-1",
        cardPath: "cards/F-1.md",
        filesInScope: ["**"],
        fast: { cardText: "the card" },
      });
    const reviewerModel = () => {
      const r = specs.find(isReviewer);
      return r?.args[(r?.args.indexOf("--model") ?? -2) + 1];
    };
    return { run, calls, written, reviewerModel };
  };

  it("commits the card first, then merges a small change reviewed by the lighter model", async () => {
    const s = fastScenario("4\t1\tsrc/a.ts\n60\t0\tcards/F-1.md\n");
    const r = await s.run();
    expect(s.written[0]).toMatch(/cards[\\/]F-1\.md$/);
    expect(
      s.calls.some(
        (c) => c.args.join(" ") === "commit -m card F-1: fast-lane card",
      ),
    ).toBe(true);
    expect(r.outcome).toEqual({ kind: "merged", sha: "sha1" });
    expect(s.reviewerModel()).toBe("sonnet");
  });

  it("sends a change past the fast lane to the owner as a PR, saying why", async () => {
    const s = fastScenario("70\t5\tsrc/a.ts\n");
    const r = await s.run();
    expect(r.outcome).toEqual({
      kind: "pr-opened",
      url: "https://example.test/pr/1",
    });
    expect(r.notes?.[0]).toContain("left the fast lane: 75 lines in 1 files");
    expect(s.reviewerModel()).toBe("opus");
  });
});
