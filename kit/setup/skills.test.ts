import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { skillNames } from "../../packages/runner/src/preflight/checks.js";

import { renderCard } from "./templates/skills/plan/plan.mjs";
import { addSkills, cardFrom, pickAll, pickFor } from "./templates/skills/plan/skills.mjs";

const script = fileURLToPath(new URL("./templates/skills/plan/skills.mjs", import.meta.url));
const map = {
  skills: [
    { name: "ui/redesign", discipline: "ux", why: "the process", when: "redesign" },
    { name: "ui/impeccable", discipline: "ux", why: "craft", when: "redesign" },
    { name: "ui/taste", discipline: "ux", why: "direction", when: "redesign" },
    { name: "ui/emil", discipline: "ux", why: "feel", when: "redesign" },
    {
      name: "security/hardening",
      discipline: "security",
      why: "input and sign-in",
      files: ["**/auth/**"],
      words: ["password", "log in"],
    },
    { name: "security/review", discipline: "security", why: "a second look", words: ["password"] },
    { name: "a11y/core", discipline: "accessibility", why: "keyboard", words: ["keyboard"] },
    { name: "ui/screens", discipline: "ux", why: "a screen", when: "screen" },
    { name: "docs/writing", discipline: "documentation", why: "prose", files: ["**/*.md"] },
  ],
};
const card = (o: object = {}) => ({
  id: "T-1",
  title: "feat(x): a thing",
  why: "It is missing.",
  files: ["src/a.ts"],
  criteria: [{ text: "it works", check: "`pnpm test`" }],
  ...o,
});
const names = (o: object) => pickFor(card(o), map).map((s: { name: string }) => s.name);

describe("which skills a card gets", () => {
  it("goes by its files, its words, or a discipline asked for", () => {
    expect(names({})).toEqual([]);
    expect(names({ files: ["src/auth/session.ts"] })).toContain("security/hardening");
    expect(names({ why: "People can't log in by keyboard." })).toEqual([
      "security/hardening",
      "a11y/core",
    ]);
    expect(names({ disciplines: ["accessibility"] })).toEqual(["a11y/core"]);
    expect(names({ title: "fix: a passwordless keyboardist" })).toEqual([]);
  });

  it("covers each discipline before a second skill of one, and stops at three", () => {
    const o = { ui: true, why: "The password form fails by keyboard.", files: ["README.md"] };
    expect(names(o)).toEqual(["security/hardening", "a11y/core", "ui/screens"]);
    expect(names({ why: "The password is shown." })).toEqual(["security/hardening", "security/review"]);
  });

  it("puts a discipline asked for first, by the card or by the repo's risk paths", () => {
    const o = { why: "The password form fails by keyboard.", files: ["README.md", "db/1.sql"] };
    expect(names({ ...o, disciplines: ["documentation"] })[0]).toBe("docs/writing");
    const risk = pickFor(card({ files: ["lib/session.ts"] }), map, { auth: ["lib/session.ts"] });
    expect(risk.map((s: { name: string; because: string }) => [s.name, s.because])).toEqual([
      ["security/hardening", "asked for"],
    ]);
  });

  it("gives a redesign all the design skills and nothing else", () => {
    expect(names({ redesign: true, why: "The password page looks bland." })).toEqual([
      "ui/redesign",
      "ui/impeccable",
      "ui/taste",
      "ui/emil",
    ]);
  });

  it("keeps what the plan named, and what it turned down out", () => {
    const o = { skills: ["`own/one`: ours"], skipSkills: ["ui/screens"], ui: true, why: "By keyboard." };
    const plan = { cards: [card(o)] };
    pickAll(plan, map);
    expect((plan.cards[0] as { skills?: string[] }).skills).toEqual(["`own/one`: ours", "`a11y/core`: keyboard"]);
  });
});

describe("a card file", () => {
  it("says the same as the plan it came from, in names the runner reads", () => {
    const c = card({ redesign: true, title: "feat(home): redesign the home page" });
    pickAll({ cards: [c] }, map);
    const text = renderCard(c, { date: "2026-12-26" });
    const back = cardFrom(text);
    expect(back).toMatchObject({ redesign: true, ui: true, files: ["src/a.ts"] });
    expect(text).toContain("- Redesign: a new composition, not new colours.");
    expect(skillNames(back.skills)).toEqual(["ui/redesign", "ui/impeccable", "ui/taste", "ui/emil"]);
    expect(pickFor(back, map)).toEqual([]);
  });
});

describe("copying them in", () => {
  let dir: string;
  let repo: string;
  let library: string;
  const write = (file: string, text: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "kit-skills-"));
    repo = join(dir, "repo");
    library = join(dir, "claude", "kit-skills");
    mkdirSync(repo);
    write(join(library, "map.json"), JSON.stringify(map));
    write(join(library, "security", "hardening", "SKILL.md"), "See ../../references/list.md");
    write(join(library, "security", "hardening", "LICENSE"), "MIT");
    write(join(library, "references", "list.md"), "See [more](more.md) in references/more.md");
    write(join(library, "references", "more.md"), "more");
    write(join(library, "references", "other.md"), "not linked");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("brings the license and the pages it links to, and lists it once", () => {
    const go = () => addSkills(["security/hardening"], { repo, library, map });
    expect(go()).toEqual({ copied: ["security/hardening"], missing: [] });
    for (const f of ["security/hardening/LICENSE", "references/list.md", "references/more.md"])
      expect(existsSync(join(repo, "skills", f)), f).toBe(true);
    expect(existsSync(join(repo, "skills", "references", "other.md"))).toBe(false);
    write(join(repo, "skills", "security", "hardening", "SKILL.md"), "mine now");
    expect(go().copied).toEqual([]);
    expect(readFileSync(join(repo, "skills", "security", "hardening", "SKILL.md"), "utf8")).toBe("mine now");
    expect(readFileSync(join(repo, "skills", "INDEX.md"), "utf8").match(/security\/hardening/g)).toHaveLength(1);
    expect(existsSync(join(repo, ".prettierignore"))).toBe(false);
  });

  it("keeps the repo's prettier off the copies", () => {
    write(join(repo, ".prettierignore"), "dist\n");
    addSkills(["security/hardening"], { repo, library, map });
    addSkills(["security/hardening"], { repo, library, map });
    expect(readFileSync(join(repo, ".prettierignore"), "utf8")).toBe("dist\nskills/\n");
  });

  it("CLI: picks into the plan, copies, and says when a skill is nowhere", () => {
    const plan = join(repo, "plan.json");
    write(plan, JSON.stringify({ cards: [card({ why: "The password is shown." })] }));
    const env = { ...process.env, RACHETARI_KIT_TARGET: join(dir, "claude") };
    const run = (cmd: string) =>
      spawnSync(process.execPath, [script, cmd, plan], { cwd: repo, env, encoding: "utf8" });
    expect(run("pick").stdout).toContain('+ security/hardening ("password")');
    const added = run("add");
    expect(added.stdout).toContain("copied into skills/: security/hardening");
    expect(added.stderr).toContain("security/review");
    expect(added.status).toBe(1);
  });
});
