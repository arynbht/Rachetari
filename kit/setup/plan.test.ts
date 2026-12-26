import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkCard } from "../../packages/card/src/index.js";
import { designFilled as runnerDesignFilled } from "../../packages/runner/src/preflight/checks.js";

import {
  designFilled,
  globToRegExp,
  lookState,
  mapStatus,
  parseApproval,
  readByMe,
  renderCard,
  renderPlan,
  riskTier,
  sizeCheck,
} from "./templates/skills/plan/plan.mjs";

const script = fileURLToPath(
  new URL("./templates/skills/plan/plan.mjs", import.meta.url),
);
const riskPaths = {
  auth: ["**/auth/**", "**/*auth*"],
  migrations: ["**/migrations/**", "**/*.sql"],
  ciAgentConfig: [".github/**", "rachetari.json"],
};

const card = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  title: `feat(x): ${id}`,
  why: "It is missing.",
  priority: "must",
  files: ["src/a.ts", "src/a.test.ts"],
  criteria: [{ text: "It works", check: "`pnpm test`" }],
  lines: 100,
  ...o,
});

describe("globToRegExp", () => {
  it("matches ** across folders and * within one", () => {
    expect(globToRegExp("**/auth/**").test("src/auth/login.ts")).toBe(true);
    expect(globToRegExp("**/auth/**").test("auth/login.ts")).toBe(true);
    expect(globToRegExp("**/*.sql").test("db/x/y.sql")).toBe(true);
    expect(globToRegExp("*.sql").test("db/y.sql")).toBe(false);
    expect(globToRegExp(".github/**").test(".github/workflows/ci.yml")).toBe(true);
    expect(globToRegExp("rachetari.json").test("rachetariXjson")).toBe(false);
  });
});

describe("riskTier", () => {
  it("is low when no file hits a risk path", () => {
    expect(riskTier(["src/a.ts"], riskPaths)).toEqual({ tier: "low", hits: [] });
  });
  it("is needs-you, naming the file and group, on a hit", () => {
    const r = riskTier(["src/a.ts", "src\\auth\\token.ts", "rachetari.json"], riskPaths);
    expect(r.tier).toBe("needs-you");
    expect(r.hits).toEqual([
      { file: "src/auth/token.ts", group: "auth" },
      { file: "rachetari.json", group: "ciAgentConfig" },
    ]);
  });
  it("is low with no risk paths", () => {
    expect(riskTier(["src/auth/a.ts"]).tier).toBe("low");
  });
});

describe("sizeCheck", () => {
  it("keeps everything that fits", () => {
    const r = sizeCheck([card("T-1"), card("T-2")], { lines: 1500, cards: 5, minutes: 45 });
    expect(r).toMatchObject({ kept: ["T-1", "T-2"], cut: [], lines: 200, ok: true, minutes: 6 });
  });
  it("cuts could before should before must, and reports why", () => {
    const cards = [
      card("T-1", { priority: "could", lines: 200 }),
      card("T-2", { priority: "must", lines: 200 }),
      card("T-3", { priority: "should", lines: 200 }),
    ];
    const r = sizeCheck(cards, { lines: 400, cards: 5 });
    expect(r.kept).toEqual(["T-2", "T-3"]);
    expect(r.cut).toHaveLength(1);
    expect(r.cut[0]).toMatchObject({ id: "T-1", priority: "could" });
    expect(r.cut[0].reason).toContain("line budget");
    expect(r.ok).toBe(true);
  });
  it("applies the card cap", () => {
    const cards = ["T-1", "T-2", "T-3"].map((id) => card(id, { priority: "should" }));
    const r = sizeCheck(cards, { lines: 1500, cards: 2 });
    expect(r.kept).toEqual(["T-1", "T-2"]);
    expect(r.cut[0].reason).toContain("2-card cap");
  });
  it("cuts a card that needs a cut card", () => {
    const cards = [
      card("T-1", { priority: "must", lines: 300 }),
      card("T-2", { priority: "should", lines: 300 }),
      card("T-3", { priority: "should", lines: 10, dependsOn: ["T-2"] }),
    ];
    const r = sizeCheck(cards, { lines: 400, cards: 5 });
    expect(r.kept).toEqual(["T-1"]);
    expect(r.cut.map((c) => c.id)).toEqual(["T-2", "T-3"]);
    expect(r.cut[1].reason).toBe("needs T-2, which was cut");
  });
  it("lifts a card a must depends on to must", () => {
    const cards = [
      card("T-1", { priority: "must", lines: 150, dependsOn: ["T-2"] }),
      card("T-2", { priority: "could", lines: 150 }),
      card("T-3", { priority: "should", lines: 150 }),
    ];
    const r = sizeCheck(cards, { lines: 300, cards: 5 });
    expect(r.kept).toEqual(["T-1", "T-2"]);
  });
  it("keeps a must that does not fit for the next run, with what needs it", () => {
    const cards = [
      card("T-1", { lines: 300 }),
      card("T-2", { lines: 300 }),
      card("T-3", { lines: 10, dependsOn: ["T-2"] }),
    ];
    const r = sizeCheck(cards, { lines: 400, cards: 5 });
    expect(r.kept).toEqual(["T-1"]);
    expect(r.later.map((c) => c.reason)).toEqual(["over the 400-line budget (600)", "needs T-2"]);
    expect(r).toMatchObject({ cut: [], ok: true });
  });
  it("counts only the cards I read, so a long plan that merges by itself is one run", () => {
    const cards = Array.from({ length: 24 }, (_, i) => card(`T-${i + 1}`));
    cards[3] = card("T-4", { files: ["src/auth/x.ts"] });
    cards[4] = card("T-5", { files: [".claude/agents/b.md"] }); // refused by the run: nothing to read
    const budget = { lines: 1500, cards: 5 };
    const plan = { cards, riskPaths: { ...riskPaths, ci: [".claude/**"] } };
    const r = sizeCheck(cards, budget, readByMe(plan));
    expect(r).toMatchObject({ toRead: 1, lines: 100, later: [], cut: [] });
    expect(r.kept).toHaveLength(24);
    // When every card opens a pull request, I read them all.
    expect(sizeCheck(cards, budget, readByMe({ ...plan, deliver: "pr" })).toRead).toBe(5);
  });
  it("flags a card over the per-card limits", () => {
    const r = sizeCheck(
      [
        card("T-1", {
          files: "abcdefghijk".split(""),
          criteria: Array(6).fill({ text: "x", check: "y" }),
          lines: 301,
        }),
        card("T-2", { files: "abcdefghij".split("") }),
      ],
      { lines: 1500, cards: 5 },
    );
    expect(r.tooBig).toEqual([{ id: "T-1", why: "11 files, 6 criteria, 301 lines" }]);
    expect(r.ok).toBe(false);
  });
  it("flags a redesign that isn't marked as one", () => {
    const cards = [
      card("T-1", { title: "feat(home): overhaul the home page", ui: true }),
      card("T-2", { title: "feat(home): overhaul the home page", redesign: true }),
      card("T-3", { title: "feat(home): bigger buttons", ui: true }),
    ];
    const r = sizeCheck(cards);
    expect(r.unmarked).toEqual(["T-1"]);
    expect(r.ok).toBe(false);
  });
  it("flags a check that takes an eye, which no run has", () => {
    const criteria = [
      { text: "/book links home", check: "`npm test`: test/book.test.js follows it" },
      { text: "it saves its pictures", check: "`npm run shots` writes 3 screenshots" },
      { text: "fits a phone", check: "`npm run dev`, then full-page screenshots of /book" },
      { text: "follows DESIGN.md", check: "compared by eye with /" },
    ];
    const r = sizeCheck([card("T-1", { criteria })]);
    expect(r.byEye.map((c) => c.text)).toEqual(["fits a phone", "follows DESIGN.md"]);
    expect(r.ok).toBe(false);
  });
});

describe("parseApproval", () => {
  const ids = ["T-0001", "T-0003", "T-0005"];
  it("reads go", () => {
    expect(parseApproval("go", ids)).toEqual({
      ok: true,
      approved: ids,
      excluded: [],
      answers: {},
    });
    expect(parseApproval("  Go \n", ids).ok).toBe(true);
  });
  it("reads exclusions and answers, matching ids by number", () => {
    const r = parseApproval("go except T-3; T-5: use UTC; with a semicolon-free answer", ids);
    expect(r).toMatchObject({ ok: false });
    const r2 = parseApproval("go except T-3; T-5: use UTC", ids);
    expect(r2).toEqual({
      ok: true,
      approved: ["T-0001", "T-0005"],
      excluded: ["T-0003"],
      answers: { "T-0005": "use UTC" },
    });
  });
  it("rejects anything else", () => {
    for (const bad of ["", "going", "yes", "go T-3", "go except", "go except T-9", "go except T-3; T-3: x", "go except T-3:"])
      expect(parseApproval(bad, ids).ok, bad).toBe(false);
  });
});

describe("renderCard", () => {
  it("writes a v2 card that passes checkCard", () => {
    const text = renderCard(
      card("T-0101", {
        assumptions: ["The importer stays."],
        outOfScope: ["The importer."],
        questions: [{ text: "Which zone?", recommended: "UTC" }],
      }),
      { date: "2026-12-09", tier: "low" },
    );
    const r = checkCard(text);
    expect(r.errors).toEqual([]);
    expect(r.format).toBe(2);
    expect(r.card.status).toBe("draft");
  });
  it("writes the cards it depends on, which is all the runner reads the order from", () => {
    const text = renderCard(
      card("T-0104", { dependsOn: ["T-0101", "T-0102"] }),
      { date: "2026-12-09" },
    );
    const r = checkCard(text);
    expect(r.errors).toEqual([]);
    expect(r.card.dependsOn).toEqual(["T-0101", "T-0102"]);
    const alone = renderCard(card("T-0105"), { date: "2026-12-09" });
    expect(alone).not.toContain("depends_on");
  });
  it("passes with the defaults for the optional lists", () => {
    const r = checkCard(renderCard(card("T-0102"), { date: "2026-12-09" }));
    expect(r.errors).toEqual([]);
  });
  it("fails checkCard when a criterion has no check", () => {
    const bad = renderCard(card("T-0103", { criteria: [{ text: "x", check: "" }] }), {
      date: "2026-12-09",
    });
    expect(checkCard(bad).ok).toBe(false);
  });
});

describe("renderPlan and the CLI", () => {
  const plan = {
    date: "2026-12-09",
    budget: { lines: 250, cards: 5, minutes: 10 },
    deliver: "pr",
    riskPaths,
    cards: [
      card("T-0001", { assumptions: ["A is stable."] }),
      card("T-0002", { files: ["src/auth/x.ts"], priority: "should" }),
      card("T-0003", { priority: "could" }),
    ],
    questions: [{ card: "T-0002", text: "Which provider?", recommended: "none" }],
  };
  it("shows the estimate, the cut, the questions and the risk", () => {
    const page = renderPlan(plan);
    expect(page).toContain("200 of 250 lines");
    expect(page).toContain("about 8 of 10 min");
    expect(page).toContain("2 card(s); 0 merge by themselves.");
    expect(page).toContain("You merge these (risk path): T-0002.");
    expect(page).not.toContain("won't build");
    const steering = [card("T-0001", { files: ["CLAUDE.md"] }), card("T-0002", { dependsOn: ["T-0001"] })];
    expect(renderPlan({ ...plan, riskPaths: { ci: ["CLAUDE.md"] }, cards: steering })).toMatch(
      /The run won't build these .* in a session: T-0001, T-0002\./,
    );
    expect(page).toContain("- T-0003 (could, 100 lines): over the 250-line budget (300).");
    expect(page).toContain("T-0002: Which provider? Recommended: none.");
    expect(page).toContain("A is stable.");
  });
  it("runs size, tier and approve from the command line", () => {
    const file = join(mkdtempSync(join(tmpdir(), "plan-")), "plan.json");
    writeFileSync(file, JSON.stringify(plan));
    const run = (...a: string[]) =>
      spawnSync(process.execPath, [script, ...a], { encoding: "utf8" });
    const size = run("size", file);
    expect(size.status).toBe(0);
    expect(JSON.parse(size.stdout).kept).toEqual(["T-0001", "T-0002"]);
    expect(JSON.parse(run("tier", file).stdout)["T-0002"].tier).toBe("needs-you");
    expect(JSON.parse(run("approve", file, "go except T-2").stdout).approved).toEqual([
      "T-0001",
      "T-0003",
    ]);
    expect(run("approve", file, "nope").status).toBe(1);
    expect(run("bogus").status).toBe(2);
  });
});

describe("a look before UI cards", () => {
  const plan = {
    date: "2026-12-26",
    budget: { lines: 150, cards: 5 },
    deliver: "pr",
    cards: [card("T-0001"), card("T-0002", { ui: true, lines: 50 }), card("T-0003", { ui: true, priority: "could" })],
    questions: [{ card: "look", text: "Which look: 1 Ledger, 2 Poster, 3 Desk, or a mix?", recommended: "2" }],
  };
  const repo = (design?: string) => {
    const dir = mkdtempSync(join(tmpdir(), "plan-look-"));
    writeFileSync(join(dir, "plan.json"), JSON.stringify(plan));
    if (design !== undefined) writeFileSync(join(dir, "DESIGN.md"), design);
    return dir;
  };
  const approve = (dir: string, reply: string) =>
    JSON.parse(spawnSync(process.execPath, [script, "approve", "plan.json", reply], { cwd: dir, encoding: "utf8" }).stdout);

  it("tells a real DESIGN.md from an empty one, by the same rule as preflight", () => {
    const empty = [
      "",
      "Status: draft\n\n# Design\n\n## Colour\n",
      "# Design\n\n- Accent: <colour>\n- **Type:**\n\n---\n",
      "# Design\n\n<!-- Say what the\nscreens look like. -->\n\n<the idea in a sentence>\n",
    ];
    const real = ["# Design\n\n- Accent: #d9480f\n", "Buttons use `<Button>`.\r\n", "- **Type:** Figtree\n"];
    for (const f of [designFilled, runnerDesignFilled]) {
      for (const text of empty) expect(f(text), text).toBe(false);
      for (const text of real) expect(f(text), text).toBe(true);
    }
  });

  it("prints whether the repo has a look", () => {
    expect(lookState(repo())).toBe("missing");
    expect(lookState(repo("# Design\n"))).toBe("unfilled");
    const r = spawnSync(process.execPath, [script, "look", repo("Warm paper, one red.\n")], { encoding: "utf8" });
    expect(r.stdout.trim()).toBe("ready");
  });

  it("refuses a bare go for a UI card until I say which look, or DESIGN.md has one", () => {
    const dir = repo();
    for (const reply of ["go", "go except T-1", "go except look", "go except look:"])
      expect(approve(dir, reply).ok, reply).toBe(false);
    expect(approve(dir, "go").error).toContain("go except look:");
    expect(approve(dir, "go except look: 2 with the type of 1; T-1")).toEqual({
      ok: true,
      approved: ["T-0002", "T-0003"],
      excluded: ["T-0001"],
      answers: { look: "2 with the type of 1" },
    });
    // T-0003 was cut to fit, so with T-0002 held back no screen is built.
    expect(approve(dir, "go except T-2").ok).toBe(true);
    const { questions, ...unasked } = plan;
    const ready = repo("Warm paper, one red.\n");
    // It has a look, and the plan asks for a new one all the same.
    expect(questions).toHaveLength(1);
    expect(approve(ready, "go").ok).toBe(false);
    writeFileSync(join(ready, "plan.json"), JSON.stringify(unasked));
    expect(approve(ready, "go").ok).toBe(true);
    // A redesign replaces the look that is there, so it always needs a pick.
    const redesign = { ...unasked, cards: [card("T-0001", { redesign: true })] };
    writeFileSync(join(ready, "plan.json"), JSON.stringify(redesign));
    expect(approve(ready, "go").error).toContain("go except look:");
  });

  it("asks on the plan page how to answer", () => {
    const page = renderPlan(plan);
    expect(page).toContain("- look: Which look: 1 Ledger, 2 Poster, 3 Desk, or a mix? Recommended: 2.");
    expect(page).toContain("Approve with `go except look: <1, 2, 3 or a mix>`");
  });

  it("names DESIGN.md first under a UI card's skills, once, and on no other card", () => {
    const skills = (o: Record<string, unknown>) =>
      checkCard(renderCard(card("T-0001", o), { date: "2026-12-26" })).card.skills;
    const design = "`ui/frontend-design`";
    expect(skills({ ui: true, skills: [design] })).toEqual(["`DESIGN.md`: the look to build to", design]);
    expect(skills({ ui: true, skills: ["`DESIGN.md`"] })).toEqual(["`DESIGN.md`"]);
    expect(skills({ skills: [design] })).toEqual([design]);
  });
});

describe("map: what floorplan has drawn", () => {
  const git = (cwd: string, ...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_COMMITTER_DATE: "2026-12-20T10:00:00Z", GIT_AUTHOR_DATE: "2026-12-20T10:00:00Z" },
    });
  function repo(): string {
    const dir = mkdtempSync(join(tmpdir(), "plan-map-"));
    git(dir, "init", "-q");
    writeFileSync(join(dir, "a.ts"), "export {};\n");
    git(dir, "add", "a.ts");
    git(dir, "commit", "-q", "-m", "start");
    return dir;
  }
  const at = (iso: string) => new Date(iso);

  it("says none with no floorplan folder, and blueprint with only plan.json", () => {
    const dir = repo();
    expect(mapStatus(dir).state).toBe("none");
    mkdirSync(join(dir, "floorplan"));
    writeFileSync(join(dir, "floorplan", "plan.json"), "{}");
    expect(mapStatus(dir).state).toBe("blueprint");
  });

  it("says fresh for a map drawn after the last commit, stale with the count after it", () => {
    const dir = repo();
    mkdirSync(join(dir, "floorplan"));
    const map = join(dir, "floorplan", "architecture.json");
    writeFileSync(map, "{}");
    utimesSync(map, at("2026-12-21T00:00:00Z"), at("2026-12-21T00:00:00Z"));
    expect(mapStatus(dir)).toMatchObject({ state: "fresh", commitsSince: 0 });

    utimesSync(map, at("2026-12-19T00:00:00Z"), at("2026-12-19T00:00:00Z"));
    expect(mapStatus(dir)).toMatchObject({ state: "stale", commitsSince: 1 });
  });

  it("prints the status as JSON from the command line", () => {
    const dir = repo();
    const r = spawnSync("node", [script, "map", dir], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ state: "none", drawnAt: null, commitsSince: null });
  });
});
