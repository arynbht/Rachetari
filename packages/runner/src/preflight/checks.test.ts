import { describe, expect, it } from "vitest";

import { defaultCardValidator } from "./card.js";
import {
  checkCard,
  skillNames,
  checkCleanCheckout,
  checkDrive,
  checkReviewBudget,
  checkSlots,
} from "./checks.js";
import { fakeDeps } from "./fakes.js";
import { runPreflight } from "./run.js";

const REPO = "E:/Projects/app";
const RJ = `${REPO}/rachetari.json`;
const MJ = "C:/Users/me/.rachetari/machine.json";
const machine = {
  version: 1,
  slots: 3,
  limitPercent: 80,
  agent: { cpuPercent: 13, ramGb: 3 },
};
const rachetari = {
  version: 1,
  reviewBudget: { linesPerRun: 1500, cardsPerRun: 5, minutesPerDay: 45 },
  riskPaths: { auth: ["**/auth/**"], deps: ["**/package.json"], none: [] },
};
const usage = { runningAgents: 0, reviewableLines: 0, cards: 0 };
// A card that is valid under the card package: a draft, and the same card made ready.
const template = `---
format: 2
id: T-0001
status: draft
risk: low
branch: card/T-0001
held_by: nobody
created: 2026-12-08
source: prompt
---
# T-0001 · feat(x): do the thing

## Why

It is missing.

## Assumptions

- none

## Acceptance criteria

- [ ] A1: Works · check: \`pnpm test\`

## Files in scope

- \`src/a.ts\`

## Out of scope

- Other things.

## Constraints

- No new dependencies.

## Skills

- none

## Stop and ask

- Anything else.

## Next step

Start at A1.

## Decisions

- none

## Questions for me

- none

## Parked

- none

## Done

- [ ] Every criterion ticked
- [ ] Draft PR opened: #

### Evidence

none
`;
const goodCard = template.replace("status: draft", "status: ready");

const files = {
  [`${REPO}/x`]: "",
  [RJ]: JSON.stringify(rachetari),
  [MJ]: JSON.stringify(machine),
};

describe("checkDrive", () => {
  it("fails when the drive is not mounted", async () => {
    const r = await checkDrive(fakeDeps(), REPO);
    expect(r.status).toBe("fail");
    expect(r.reason).toContain("E:");
  });
  it("passes when the repo path exists", async () => {
    expect((await checkDrive(fakeDeps({ files }), REPO)).status).toBe("pass");
  });
});

describe("checkCleanCheckout", () => {
  it("passes on empty porcelain", async () => {
    expect((await checkCleanCheckout(fakeDeps(), REPO)).status).toBe("pass");
  });
  it("fails on changes", async () => {
    const r = await checkCleanCheckout(
      fakeDeps({ git: { stdout: " M a.ts\n?? b.ts\n" } }),
      REPO,
    );
    expect(r.status).toBe("fail");
    expect(r.reason).toContain("2 uncommitted");
  });
  it("fails on a timeout and on a git error", async () => {
    expect(
      (
        await checkCleanCheckout(
          fakeDeps({ git: { timedOut: true, code: 1 } }),
          REPO,
        )
      ).reason,
    ).toContain("timed out");
    expect(
      (
        await checkCleanCheckout(
          fakeDeps({ git: { code: 128, stderr: "not a repo" } }),
          REPO,
        )
      ).status,
    ).toBe("fail");
  });
});

describe("checkSlots", () => {
  it("passes with a free slot and headroom", async () => {
    expect((await checkSlots(fakeDeps({ files }), usage, MJ)).status).toBe(
      "pass",
    );
  });
  it("finds machine.json under RACHETARI_HOME", async () => {
    const deps = fakeDeps({
      files: { "D:/rh/machine.json": JSON.stringify(machine) },
      env: { RACHETARI_HOME: "D:/rh" },
    });
    expect((await checkSlots(deps, usage)).status).toBe("pass");
  });
  it("takes up to three cards on a machine nobody has measured, while CPU and RAM allow", async () => {
    const r = await checkSlots(fakeDeps(), usage, MJ);
    expect(r.status).toBe("pass");
    expect(r.reason).toContain("isn't measured");
    const spike = fakeDeps({ cpu: 70 });
    expect((await checkSlots(spike, usage, MJ)).status).toBe("pass");
    const at = (runningAgents: number) =>
      checkSlots(fakeDeps(), { ...usage, runningAgents }, MJ);
    expect((await at(2)).status).toBe("pass");
    expect((await at(3)).status).toBe("fail");
    const low = fakeDeps({ freeRamGb: 1.5 });
    expect((await checkSlots(low, usage, MJ)).reason).toContain("RAM");
  });
  it("takes a third card only with 4 GB of RAM free", async () => {
    const at = (freeRamGb: number, runningAgents: number) =>
      checkSlots(
        fakeDeps({ files, freeRamGb }),
        { ...usage, runningAgents },
        MJ,
      );
    expect((await at(3.9, 1)).status).toBe("pass");
    expect((await at(3.9, 2)).reason).toContain("at most 2 cards at once");
    expect((await at(4, 2)).status).toBe("pass");
  });
  it("fails when machine.json is unreadable or newer", async () => {
    expect(
      (await checkSlots(fakeDeps({ files: { [MJ]: "{" } }), usage, MJ)).reason,
    ).toContain("unreadable");
    expect(
      (
        await checkSlots(
          fakeDeps({
            files: { [MJ]: JSON.stringify({ ...machine, version: 2 }) },
          }),
          usage,
          MJ,
        )
      ).reason,
    ).toContain("newer");
  });
  it("fails with every slot busy", async () => {
    const r = await checkSlots(
      fakeDeps({ files }),
      { ...usage, runningAgents: 3 },
      MJ,
    );
    expect(r.status).toBe("fail");
  });
  it("fails on live CPU or RAM", async () => {
    expect(
      (await checkSlots(fakeDeps({ files, cpu: 70 }), usage, MJ)).reason,
    ).toContain("CPU");
    expect(
      (await checkSlots(fakeDeps({ files, freeRamGb: 2 }), usage, MJ)).reason,
    ).toContain("RAM");
  });
  it("RAM is measured, never machine.json's assumed figure (trial F10)", async () => {
    // machine.json assumes 3 GB per agent; 2.4 GB free refused the trial's first card.
    const at = (free: number, agentRamGb?: number) =>
      checkSlots(
        fakeDeps({ files, freeRamGb: free }),
        { ...usage, ...(agentRamGb !== undefined ? { agentRamGb } : {}) },
        MJ,
      );
    expect((await at(2.4)).status).toBe("pass");
    expect((await at(1.9)).reason).toContain("under 2.0 GB (the floor)");
    expect((await at(2.4, 2.6)).reason).toContain(
      "under 2.6 GB (the most one card used this run)",
    );
    expect((await at(3, 2.6)).status).toBe("pass");
  });
});

describe("checkReviewBudget", () => {
  it("passes with budget left", async () => {
    expect(
      (await checkReviewBudget(fakeDeps({ files }), RJ, usage)).status,
    ).toBe("pass");
  });
  it("fails when cards or lines are used up", async () => {
    expect(
      (await checkReviewBudget(fakeDeps({ files }), RJ, { ...usage, cards: 5 }))
        .reason,
    ).toContain("card");
    expect(
      (
        await checkReviewBudget(fakeDeps({ files }), RJ, {
          ...usage,
          reviewableLines: 1500,
        })
      ).reason,
    ).toContain("line");
  });
  it("fails when rachetari.json is missing", async () => {
    expect((await checkReviewBudget(fakeDeps(), RJ, usage)).status).toBe(
      "fail",
    );
  });
});

describe("defaultCardValidator", () => {
  it("accepts the kit template once ready, and reads its files", () => {
    const v = defaultCardValidator.validate(goodCard);
    expect(v).toMatchObject({ valid: true, approved: true });
    expect(v.filesInScope).toContain("src/a.ts");
  });
  it("a draft is valid but not approved", () => {
    expect(defaultCardValidator.validate(template).approved).toBe(false);
  });
  it("names a missing heading", () => {
    const v = defaultCardValidator.validate(
      goodCard.replace("## Why", "## Because"),
    );
    expect(v.valid).toBe(false);
    expect(v.problems.join()).toContain("## Why");
  });
});

describe("checkCard", () => {
  it("passes a valid, approved card outside risk paths", async () => {
    expect((await checkCard(fakeDeps({ files }), RJ, goodCard)).status).toBe(
      "pass",
    );
  });
  it("fails an invalid or unapproved card", async () => {
    expect((await checkCard(fakeDeps({ files }), RJ, "nope")).reason).toContain(
      "not valid",
    );
    expect(
      (await checkCard(fakeDeps({ files }), RJ, template)).reason,
    ).toContain("not approved");
  });
  it("fails a card whose scope touches a risk path", async () => {
    const card = goodCard.replace(
      "- `src/a.ts`\n",
      "- `src/auth/login.ts`\n- `package.json`\n",
    );
    const r = await checkCard(fakeDeps({ files }), RJ, card);
    expect(r.status).toBe("fail");
    expect(r.reason).toContain("auth");
  });
  it("passes a migration the card names, unless another risk group has it too", async () => {
    const card = goodCard.replace(
      "- `src/a.ts`\n",
      "- `db/migrations/2.sql`\n",
    );
    const check = (riskPaths: Record<string, string[]>) =>
      checkCard(
        fakeDeps({
          files: {
            ...files,
            [RJ]: JSON.stringify({ ...rachetari, riskPaths }),
          },
        }),
        RJ,
        card,
      );
    const migrations = ["**/migrations/**"];
    expect((await check({ migrations })).status).toBe("pass");
    const both = await check({ migrations, billing: ["db/**"] });
    expect(both.reason).toContain('risk path group "billing"');
  });
  it("uses an injected validator", async () => {
    const validator = {
      validate: () => ({
        valid: true,
        approved: true,
        filesInScope: ["db/a.sql"],
        problems: [],
      }),
    };
    const deps = fakeDeps({
      files: {
        ...files,
        [RJ]: JSON.stringify({ ...rachetari, riskPaths: { m: ["**/*.sql"] } }),
      },
    });
    expect((await checkCard(deps, RJ, "", validator)).status).toBe("fail");
  });
});

describe("runPreflight", () => {
  const input = {
    repoPath: REPO,
    rachetariJsonPath: RJ,
    cardText: goodCard,
    usage,
    machineJsonPath: MJ,
  };
  it("returns one result per check and ok when all pass", async () => {
    const r = await runPreflight(fakeDeps({ files }), input);
    expect(r.results.map((x) => x.id)).toEqual([
      "drive",
      "clean-checkout",
      "review-budget",
      "card",
      "slots",
    ]);
    expect(r.ok).toBe(true);
  });
  it("is not ok when one check fails, and still reports the rest", async () => {
    const r = await runPreflight(
      fakeDeps({ files, git: { stdout: " M a" } }),
      input,
    );
    expect(r.ok).toBe(false);
    expect(r.results).toHaveLength(5);
  });
  it("skips repo checks when the drive is down", async () => {
    const r = await runPreflight(
      fakeDeps({ files: { [MJ]: JSON.stringify(machine) } }),
      input,
    );
    expect(r.ok).toBe(false);
    expect(
      r.results.filter((x) => x.reason.startsWith("skipped")),
    ).toHaveLength(3);
  });
});

describe("checkCard, named skills (trial F25)", () => {
  const withSkills = (lines: string) =>
    goodCard.replace("## Skills\n\n- none", `## Skills\n\n${lines}`);

  it("reads the skill from a code span or the first word, and skips none", () => {
    expect(
      skillNames([
        "`ui/frontend-design` — the page is new",
        "quality/deslop: before commit",
        "none",
      ]),
    ).toEqual(["ui/frontend-design", "quality/deslop"]);
  });

  it("fails a card that names a skill the repo doesn't have", async () => {
    const card = withSkills(
      "- `ui/frontend-design` — new page\n- `motion/animate` — transitions",
    );
    const deps = fakeDeps({
      files: { ...files, [`${REPO}/skills/ui/frontend-design/SKILL.md`]: "x" },
    });
    const r = await checkCard(deps, RJ, card);
    expect(r.status).toBe("fail");
    expect(r.reason).toContain("motion/animate");
    expect(r.reason).not.toContain("ui/frontend-design,");
  });

  it("passes when each skill is in skills/ or .claude/skills/", async () => {
    const card = withSkills(
      "- `ui/frontend-design` — new page\n- `deslop` — before commit",
    );
    const deps = fakeDeps({
      files: {
        ...files,
        [`${REPO}/skills/ui/frontend-design/SKILL.md`]: "x",
        [`${REPO}/.claude/skills/deslop/SKILL.md`]: "x",
      },
    });
    expect((await checkCard(deps, RJ, card)).status).toBe("pass");
  });

  it("fails a card that names DESIGN.md while the repo has no look in it", async () => {
    const card = withSkills("- `DESIGN.md`: the look to build to");
    const check = (design: Record<string, string>) =>
      checkCard(fakeDeps({ files: { ...files, ...design } }), RJ, card);
    const missing = await check({});
    expect(missing.status).toBe("fail");
    expect(missing.reason).toContain("DESIGN.md, but the repo has none");
    const unfilled = await check({
      [`${REPO}/DESIGN.md`]: "# Design\n\n## Colour\n\n- <colour>\n",
    });
    expect(unfilled.status).toBe("fail");
    expect(unfilled.reason).toContain("it isn't filled in");
    const real = await check({
      [`${REPO}/DESIGN.md`]: "# Design\n\n- Accent: #d9480f\n",
    });
    expect(real.status).toBe("pass");
    expect((await checkCard(fakeDeps({ files }), RJ, goodCard)).status).toBe(
      "pass",
    );
  });
});
