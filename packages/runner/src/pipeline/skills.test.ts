import { describe, expect, it } from "vitest";

import {
  claudeJson,
  fakeGit,
  fakePipelineDeps,
  fakeProc,
  ok,
} from "./fakes.js";
import { runCard } from "./run-card.js";
import { readCardHelp, SKILL_MAX_CHARS, skillsBrief } from "./skills.js";
import type { CardRunInput, RunEvent } from "./types.js";

// 2 of 25 trial cards named a skill, and one builder in seven never opened the one it was
// given. The text now comes with the brief, for the builder and for its reviewer.

const card = (skills: string[], constraints: string[] = []) =>
  [
    "# T-1: A card",
    "",
    "## Constraints",
    ...constraints.map((c) => `- ${c}`),
    "",
    "## Skills",
    ...skills.map((s) => `- ${s}`),
    "",
  ].join("\n");
const REDESIGN =
  "Redesign: a new composition, not new colours. Layout, type, spacing and shape change; content and behaviour stay.";
const SKILL = (rule: string) =>
  `---\nname: x\ndescription: hidden\n---\n# X\n\n${rule}\n`;
const FILES: Record<string, string> = {
  "skills/security/hardening/SKILL.md": SKILL("Check input on the server."),
  ".claude/skills/ui/taste/SKILL.md": SKILL("Pick one bold idea."),
  "skills/ui/fixing-forms/SKILL.md": SKILL("Tie each label to its field."),
};

const readText = (files: Record<string, string>) => (path: string) => {
  const key = Object.keys(files).find((k) => path.endsWith(`/${k}`));
  return key === undefined
    ? Promise.reject(new Error(`no ${path}`))
    : Promise.resolve(files[key] ?? "");
};
const help = (text: string, files = FILES) =>
  readCardHelp(
    { readText: readText({ ...files, "CARD.md": text }) },
    "/wt",
    "CARD.md",
  );

describe("the skills a card names", () => {
  it("are read from the card's worktree, without frontmatter, each once", async () => {
    const h = await help(
      card([
        "`security/hardening` — input",
        "`ui/taste` — the look",
        "`DESIGN.md` — the look",
        "`ui/taste`",
        "`ui/gone`",
        "`../../etc`",
      ]),
    );
    expect(h).toEqual({
      redesign: false,
      skills: [
        {
          name: "security/hardening",
          folder: "skills/security/hardening",
          text: "# X\n\nCheck input on the server.",
          safety: true,
        },
        {
          name: "ui/taste",
          folder: ".claude/skills/ui/taste",
          text: "# X\n\nPick one bold idea.",
          safety: false,
        },
      ],
    });
  });

  it("count as safety by the map's discipline too, and a broken map is no map", async () => {
    const text = card(["`ui/fixing-forms`"]);
    const map = JSON.stringify([
      null,
      { name: "ui/fixing-forms", discipline: "accessibility", why: "x" },
    ]);
    const safety = async (skillsMap: string) =>
      (await help(text, { ...FILES, "skills/map.json": skillsMap })).skills[0]
        ?.safety;
    expect(await safety(map)).toBe(true);
    expect(await safety(`{"skills":${map}}`)).toBe(true);
    for (const broken of ["{", "null", "3"])
      expect(await safety(broken)).toBe(false);
  });

  it("see a redesign only in a constraint that starts with it", async () => {
    expect((await help(card([], [REDESIGN]))).redesign).toBe(true);
    expect((await help(card([], ["No redesign: keep it"]))).redesign).toBe(
      false,
    );
    expect(await readCardHelp({ readText: readText({}) }, "/wt", "x")).toEqual({
      skills: [],
      redesign: false,
    });
  });
});

describe("the brief's part on skills", () => {
  it("is nothing for a card with no skill and no redesign", async () => {
    expect(skillsBrief("builder", await help(card(["none"])), "whole")).toBe(
      "",
    );
  });

  it("names a skill that is too long instead of carrying it", async () => {
    const long = "x".repeat(SKILL_MAX_CHARS + 1);
    const text = skillsBrief(
      "builder",
      await help(card(["`ui/long`", "`ui/taste`"]), {
        ...FILES,
        "skills/ui/long/SKILL.md": long,
      }),
      "whole",
    );
    expect(text).not.toContain(long);
    expect(text).toMatch(/in full before you start:\n- ui\/long: skills\/ui/);
    expect(text).toContain("Pick one bold idea.");
  });

  it("gives a small diff's reviewer the safety skills whole, and all of them on a redesign", async () => {
    const names = ["`security/hardening`", "`ui/taste`"];
    const small = skillsBrief("reviewer", await help(card(names)), "safety");
    expect(small).toContain("Check input on the server.");
    expect(small).not.toContain("Pick one bold idea.");
    expect(small).toContain("- ui/taste: .claude/skills/ui/taste/SKILL.md");
    const redesign = skillsBrief(
      "reviewer",
      await help(card(names, [REDESIGN])),
      "safety",
    );
    expect(redesign).toContain("Pick one bold idea.");
    expect(redesign).toContain("the old composition with new paint");
  });
});

const approve = JSON.stringify({ approved: true, findings: [] });
const block = JSON.stringify({
  approved: false,
  findings: [
    { severity: "blocking", where: "src/a.ts:1", evidence: "e", text: "bug" },
  ],
});
const CSS = ".a { padding: 4px; color: red; }";
const patch = (after: string) =>
  `diff --git a/a.css b/a.css\n--- a/a.css\n+++ b/a.css\n@@ -1 +1 @@\n-${CSS}\n+${after}\n`;

/** Runs one card; `reviews` and `diffs` answer in order, the last one from then on. */
async function run(
  text: string,
  o: { reviews?: string[]; diffs?: string[]; lines?: number } = {},
) {
  const reviews = [...(o.reviews ?? [approve])];
  const diffs = [...(o.diffs ?? [""])];
  const next = (list: string[]) =>
    (list.length > 1 ? list.shift() : list[0]) ?? "";
  const { git, calls } = fakeGit([
    [(a) => a.includes("-U1000000"), () => ok(next(diffs))],
    [(a) => a.includes("--numstat"), ok(`${o.lines ?? 400}\t0\tsrc/a.ts`)],
    [(a) => a[0] === "diff", ok("M\tsrc/a.ts")],
    [(a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref", ok("develop\n")],
    [(a) => a[0] === "rev-parse", ok("sha1\n")],
  ]);
  const { proc, specs } = fakeProc((s) =>
    s.bin !== "claude"
      ? {}
      : {
          stdout: claudeJson({
            result: s.input?.includes("Commit to review") ? next(reviews) : "",
          }),
        },
  );
  const events: RunEvent[] = [];
  const input: CardRunInput = {
    repoPath: "/r/app",
    cardId: "c1",
    cardPath: "CARD.md",
    filesInScope: ["src/"],
    gate: "low",
    platform: "linux",
    config: { riskPaths: {} },
  };
  const files = {
    ...FILES,
    "CARD.md": text,
    "rachetari-builder.md": "Build.",
    "rachetari-reviewer.md": "Review.",
  };
  const result = await runCard(
    fakePipelineDeps(git, proc, {
      emit: (e) => events.push(e),
      fs: { readText: readText(files) },
    }),
    input,
  );
  const briefs = specs
    .filter((s) => s.bin === "claude")
    .map((s) => s.input ?? "");
  return { result, events, briefs, calls, specs };
}

describe("a run", () => {
  it("hands the skills to the builder and the reviewer on stdin, and records them", async () => {
    const r = await run(card(["`security/hardening`", "`ui/taste`"]));
    expect(r.briefs).toHaveLength(2);
    for (const b of r.briefs) {
      expect(b).toContain("(its folder: skills/security/hardening)");
      expect(b).toContain("Check input on the server.");
      expect(b).toContain("Pick one bold idea.");
      expect(b).not.toContain("description: hidden");
    }
    expect(r.briefs[0]).toContain("follow them as you build");
    expect(r.briefs[1]).toContain("Check the diff against them");
    expect(r.specs.some((s) => s.args.join(" ").includes("bold idea"))).toBe(
      false,
    );
    const names = ["security/hardening", "ui/taste"];
    expect(r.result.skills).toEqual(names);
    expect(
      r.events.filter((e) => e.type === "agent-started").map((e) => e.skills),
    ).toEqual([names, names]);
  });

  it("names only the paths in a fix round, and the next reviewer gets the text again", async () => {
    const r = await run(card(["`ui/taste`"]), { reviews: [block, approve] });
    expect(r.briefs).toHaveLength(4);
    expect(r.briefs[2]).toContain("Fix round (review)");
    expect(r.briefs[2]).toContain("ui/taste: .claude/skills/ui/taste/SKILL.md");
    expect(r.briefs[2]).not.toContain("Pick one bold idea.");
    expect(r.briefs[3]).toContain("Pick one bold idea.");
  });

  it("keeps a small card's review light", async () => {
    const r = await run(card(["`ui/taste`"]), { lines: 5 });
    expect(r.briefs[0]).toContain("Pick one bold idea.");
    expect(r.briefs[1]).not.toContain("Pick one bold idea.");
  });

  it("says a card named none, and does not look for a redesign", async () => {
    const r = await run(card(["none"]));
    expect(r.result.skills).toEqual([]);
    expect(r.result.outcome.kind).toBe("merged");
    expect(r.calls.some((c) => c.args.includes("-U1000000"))).toBe(false);
  });

  it("sends a recolor back to be built again with the skills, then holds it", async () => {
    const recolour = patch(CSS.replace("red", "blue"));
    const r = await run(card(["`ui/taste`"], [REDESIGN]), {
      diffs: [recolour],
    });
    expect(r.briefs).toHaveLength(2);
    expect(r.briefs[1]).toContain("Fix round (check): the checks failed.");
    expect(r.briefs[1]).toContain("## redesign\nOnly colours changed.");
    expect(r.briefs[1]).toContain("Pick one bold idea.");
    expect(r.result.outcome).toMatchObject({
      kind: "held",
      reason: "checks-failed-twice",
    });
    expect(
      r.events.filter((e) => e.type === "check-finished").map((e) => e.failed),
    ).toEqual([["redesign"], ["redesign"]]);
  });

  it("goes on once the fix round replaced the design", async () => {
    const old =
      ".a{display:flex;width:9px;order:1;padding:4px;margin:1px;gap:2px;font-size:9px;line-height:1;font-weight:700}";
    const now =
      ".a{display:grid;grid-template-columns:1fr 2fr;height:50vh;padding:40px;margin:0;gap:9px;font-size:90px;line-height:2;font-weight:300}";
    const redone = patch(now).replace(CSS, old);
    const r = await run(card([], [REDESIGN]), { diffs: ["", redone] });
    expect(r.result.outcome.kind).toBe("merged");
    expect(r.result.fixRoundKinds).toEqual(["check"]);
  });

  it("leaves a redesign it can't read to the reviewer, and says so", async () => {
    const r = await run(card([], [REDESIGN]), {
      diffs: [patch(CSS).replaceAll("a.css", "Home.swift")],
    });
    expect(r.result.outcome.kind).toBe("merged");
    expect(
      r.events.some(
        (e) => e.type === "note" && /could not judge/.test(e.detail),
      ),
    ).toBe(true);
  });
});
