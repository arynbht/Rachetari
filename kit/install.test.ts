import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { installSteps } from "../install.mjs";

import {
  SOURCE,
  STAMP,
  applyTemplates,
  check,
  checkCommands,
  checkLibrary,
  defaultTarget,
  foreignWarning,
  install,
  installCommands,
  installDir,
  installLibrary,
} from "./install.mjs";

const script = fileURLToPath(new URL("./install.mjs", import.meta.url));
let tmp: string;
let source: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kit-install-"));
  source = join(tmp, "src");
  mkdirSync(join(source, "templates"), { recursive: true });
  writeFileSync(join(source, "SKILL.md"), "skill v1");
  writeFileSync(join(source, "templates", "BACKLOG.md"), "backlog");
  writeFileSync(join(source, "templates", "CARD.md"), "card");
  writeFileSync(join(source, "x.test.ts"), "not shipped");
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("install and check", () => {
  it("is missing, then current after install, with a stamp and no tests", () => {
    const target = join(tmp, "claude");
    expect(check({ target, source }).state).toBe("missing");
    install({ target, source });
    const dest = installDir(target);
    expect(existsSync(join(dest, STAMP))).toBe(true);
    expect(existsSync(join(dest, "x.test.ts"))).toBe(false);
    expect(readFileSync(join(dest, "templates", "BACKLOG.md"), "utf8")).toBe("backlog");
    expect(check({ target, source }).state).toBe("current");
  });

  it("goes stale when the kit changes, and install replaces the copy", () => {
    const target = join(tmp, "claude");
    install({ target, source });
    writeFileSync(join(source, "SKILL.md"), "skill v2");
    expect(check({ target, source }).state).toBe("stale");
    install({ target, source });
    expect(readFileSync(join(installDir(target), "SKILL.md"), "utf8")).toBe("skill v2");
    expect(check({ target, source }).state).toBe("current");
  });

  it("goes stale when the installed copy was edited", () => {
    const target = join(tmp, "claude");
    install({ target, source });
    writeFileSync(join(installDir(target), "SKILL.md"), "edited");
    expect(check({ target, source }).state).toBe("stale");
  });

  it("takes the target from RACHETARI_KIT_TARGET", () => {
    expect(defaultTarget({ RACHETARI_KIT_TARGET: "/x" })).toBe("/x");
  });

  it("CLI: --check exits 1 when missing, 0 after install, using the temp target", () => {
    const target = join(tmp, "cli");
    const run = (...a: string[]) => spawnSync(process.execPath, [script, "--target", target, ...a]);
    expect(run("--check").status).toBe(1);
    expect(run().status).toBe(0);
    expect(run("--check").status).toBe(0);
  });
});

describe("applyTemplates", () => {
  it("installs the runner's role files from the real kit (trial F6, F28)", () => {
    const repo = join(tmp, "roles");
    mkdirSync(repo);
    const r = applyTemplates({ repo, source: SOURCE, target: join(tmp, "no-user-level") });
    expect(r.written).toEqual(
      expect.arrayContaining([".claude/agents/rachetari-builder.md", ".claude/agents/rachetari-reviewer.md"]),
    );
    const builder = readFileSync(join(repo, ".claude", "agents", "rachetari-builder.md"), "utf8");
    expect(builder).toContain("STOPPED:");
    expect(builder).not.toMatch(/\bpnpm\b|\bnpm run\b/);
    expect(readFileSync(join(repo, ".claude", "agents", "rachetari-reviewer.md"), "utf8")).toContain('"approved"');
  });

  it("writes missing files, leaves identical ones, puts name.kit.ext beside differing ones", () => {
    const repo = join(tmp, "repo");
    mkdirSync(repo);
    expect(applyTemplates({ repo, source }).written).toEqual(["BACKLOG.md", "cards/TEMPLATE.md"]);
    expect(applyTemplates({ repo, source }).same).toEqual(["BACKLOG.md", "cards/TEMPLATE.md"]);
    writeFileSync(join(repo, "BACKLOG.md"), "mine");
    expect(applyTemplates({ repo, source }).kit).toEqual(["BACKLOG.kit.md"]);
    expect(readFileSync(join(repo, "BACKLOG.md"), "utf8")).toBe("mine");
    expect(readFileSync(join(repo, "BACKLOG.kit.md"), "utf8")).toBe("backlog");
  });

  it("puts the card template at cards/TEMPLATE.md, never a root CARD.md, and its .kit copy beside it", () => {
    const repo = join(tmp, "repo2");
    mkdirSync(repo);
    applyTemplates({ repo, source });
    expect(readFileSync(join(repo, "cards", "TEMPLATE.md"), "utf8")).toBe("card");
    expect(existsSync(join(repo, "CARD.md"))).toBe(false);
    writeFileSync(join(repo, "cards", "TEMPLATE.md"), "mine");
    expect(applyTemplates({ repo, source }).kit).toEqual(["cards/TEMPLATE.kit.md"]);
    expect(readFileSync(join(repo, "cards", "TEMPLATE.kit.md"), "utf8")).toBe("card");
    expect(existsSync(join(repo, "BACKLOG.md.kit"))).toBe(false);
  });

  it("registers days/DAY.md and the /plan skill files, with .kit copies beside differing ones", () => {
    const repo = join(tmp, "repo3");
    mkdirSync(repo);
    mkdirSync(join(source, "templates", "days"), { recursive: true });
    mkdirSync(join(source, "templates", "skills", "plan"), { recursive: true });
    writeFileSync(join(source, "templates", "days", "DAY.md"), "day");
    writeFileSync(join(source, "templates", "skills", "plan", "SKILL.md"), "plan skill");
    writeFileSync(join(source, "templates", "skills", "plan", "plan.mjs"), "plan js");
    const planned = [
      "days/DAY.md",
      ".claude/skills/plan/SKILL.md",
      ".claude/skills/plan/plan.mjs",
    ];
    mkdirSync(join(repo, "days"));
    const r = applyTemplates({ repo, source });
    expect(r.written).toEqual(expect.arrayContaining(planned));
    expect(readFileSync(join(repo, ".claude", "skills", "plan", "plan.mjs"), "utf8")).toBe("plan js");
    expect(applyTemplates({ repo, source }).same).toEqual(expect.arrayContaining(planned));
    writeFileSync(join(repo, "days", "DAY.md"), "mine");
    writeFileSync(join(repo, ".claude", "skills", "plan", "plan.mjs"), "mine");
    const k = applyTemplates({ repo, source }).kit;
    expect(k).toEqual(["days/DAY.kit.md", ".claude/skills/plan/plan.kit.mjs"]);
    expect(readFileSync(join(repo, "days", "DAY.md"), "utf8")).toBe("mine");
    expect(readFileSync(join(repo, "days", "DAY.kit.md"), "utf8")).toBe("day");
    expect(readFileSync(join(repo, ".claude", "skills", "plan", "plan.kit.mjs"), "utf8")).toBe("plan js");
  });

  it("the real kit ships the day doc and the plan skill templates", () => {
    const repo = join(tmp, "repo4");
    mkdirSync(join(repo, "days"), { recursive: true });
    const r = applyTemplates({ repo });
    expect(r.written).toEqual(
      expect.arrayContaining(["days/DAY.md", ".claude/skills/plan/SKILL.md", ".claude/skills/plan/plan.mjs"]),
    );
  });
});

describe("command skills at user level", () => {
  const cmd = (name: string) => join(source, "templates", "skills", name);
  beforeEach(() => {
    for (const n of ["card", "done"]) {
      mkdirSync(cmd(n), { recursive: true });
      writeFileSync(join(cmd(n), "SKILL.md"), `${n} v1`);
    }
  });

  it("copies each command to <target>/skills/<name>/, stamped, and --check reports them", () => {
    const target = join(tmp, "claude");
    expect(checkCommands({ target, source }).map((c) => c.state)).toEqual(["missing", "missing"]);
    expect(installCommands({ target, source }).installed).toEqual(["card", "done"]);
    expect(readFileSync(join(target, "skills", "card", "SKILL.md"), "utf8")).toBe("card v1");
    expect(existsSync(join(target, "skills", "card", STAMP))).toBe(true);
    expect(checkCommands({ target, source }).map((c) => c.state)).toEqual(["current", "current"]);
  });

  it("replaces a stale copy, and leaves a folder the kit did not stamp", () => {
    const target = join(tmp, "claude");
    installCommands({ target, source });
    writeFileSync(join(cmd("card"), "SKILL.md"), "card v2");
    expect(checkCommands({ target, source })[0].state).toBe("stale");
    installCommands({ target, source });
    expect(readFileSync(join(target, "skills", "card", "SKILL.md"), "utf8")).toBe("card v2");
    rmSync(join(target, "skills", "done", STAMP));
    expect(checkCommands({ target, source })[1].state).toBe("foreign");
    expect(installCommands({ target, source }).foreign).toEqual(["done"]);
  });

  it("copies the skills library, and leaves a folder of the person's own", () => {
    const target = join(tmp, "claude");
    const library = join(tmp, "library");
    mkdirSync(join(library, "ui"), { recursive: true });
    writeFileSync(join(library, "ui", "SKILL.md"), "ui v1");
    const state = () => checkLibrary({ target, library }).state;
    expect(state()).toBe("missing");
    expect(installLibrary({ target, library }).installed).toBe(true);
    expect(state()).toBe("current");
    writeFileSync(join(library, "ui", "SKILL.md"), "ui v2");
    expect(state()).toBe("stale");
    installLibrary({ target, library });
    const copy = join(target, "kit-skills", "ui", "SKILL.md");
    expect(readFileSync(copy, "utf8")).toBe("ui v2");
    rmSync(join(target, "kit-skills", STAMP));
    writeFileSync(copy, "mine");
    expect(state()).toBe("foreign");
    expect(installLibrary({ target, library }).installed).toBe(false);
    expect(readFileSync(copy, "utf8")).toBe("mine");
  });

  describe("a folder the kit didn't put there", () => {
    const setUp = () => {
      const target = join(tmp, "by-hand");
      const library = join(tmp, "whole");
      for (const dir of [library, join(target, "kit-skills")]) mkdirSync(dir, { recursive: true });
      writeFileSync(join(library, "map.json"), "{}");
      writeFileSync(join(library, "ui.md"), "ui\n");
      return { target, library, own: join(target, "kit-skills") };
    };

    it("says what a library lacks, what that stops, and how to swap it", () => {
      const { target, library, own } = setUp();
      writeFileSync(join(own, "ui.md"), "old");
      mkdirSync(`${own}.old`);
      const said = foreignWarning({ target, library });
      expect(said).toMatch(/^Warning: this folder was NOT updated/);
      expect(said).toContain("missing 1 of the library's 2 files, 1 out of date or changed.");
      expect(said).toContain("/plan can't pick skills for your cards");
      // The first backup name is taken, and mv would put the folder inside it.
      expect(said).toContain(`mv "${own}" "${own}.old2"`);
    });

    it("says nothing about a library that has everything, line endings aside", () => {
      const { target, library, own } = setUp();
      writeFileSync(join(own, "map.json"), "{}");
      writeFileSync(join(own, "ui.md"), "ui\r\n");
      writeFileSync(join(own, "mine.md"), "extra");
      expect(checkLibrary({ target, library }).state).toBe("foreign");
      expect(foreignWarning({ target, library })).toBeUndefined();
    });

    it("moves a command's backup out of skills/, where Claude would still load it", () => {
      const { target } = setUp();
      const said = foreignWarning({ target, library: join(tmp, "none"), commands: ["plan"] });
      expect(said).toContain(`mv "${join(target, "skills", "plan")}" "${join(target, "plan.old")}"`);
    });

    it("CLI: install and --check both end with it, and the swap clears it", () => {
      const target = join(tmp, "cli-by-hand");
      const own = join(target, "kit-skills");
      mkdirSync(own, { recursive: true });
      writeFileSync(join(own, "INDEX.md"), "old");
      const run = (...a: string[]) =>
        spawnSync(process.execPath, [script, "--target", target, ...a], { encoding: "utf8" });
      const { warning } = installSteps(["pnpm"], false).at(-1) ?? {};
      for (const r of [run(), run("--check")]) {
        expect(r.status).toBe(0);
        expect(warning?.exec(r.stdout)?.[0].trimEnd()).toMatch(/^Warning: .*[^]*leave it\.$/);
      }
      renameSync(own, `${own}.old`);
      expect(run().stdout).not.toContain("Warning");
      expect(run("--check").stdout).toMatch(/kit-skills: current\s*$/);
    });
  });

  it("CLI: install writes the commands and --check exits 1 once one is stale", () => {
    const target = join(tmp, "cli");
    const run = (...a: string[]) => spawnSync(process.execPath, [script, "--target", target, ...a]);
    expect(run().status).toBe(0);
    for (const n of ["card", "park", "done", "handoff", "plan"])
      expect(existsSync(join(target, "skills", n, STAMP))).toBe(true);
    writeFileSync(join(target, "skills", "park", "SKILL.md"), "edited");
    expect(run("--check").status).toBe(1);
  });
});

describe("applyTemplates and /setup's opt-ins", () => {
  it("leaves CHECKLIST.md and days/DAY.md out of a repo that didn't opt in, and refreshes them in one that did", () => {
    writeFileSync(join(source, "templates", "CHECKLIST.md"), "checklist");
    mkdirSync(join(source, "templates", "days"), { recursive: true });
    writeFileSync(join(source, "templates", "days", "DAY.md"), "day");
    const repo = join(tmp, "minimal");
    mkdirSync(repo);
    const r = applyTemplates({ repo, source });
    expect(r.notOptedIn).toEqual(["CHECKLIST.md", "days/DAY.md"]);
    expect(existsSync(join(repo, "CHECKLIST.md"))).toBe(false);
    expect(existsSync(join(repo, "days"))).toBe(false);
    writeFileSync(join(repo, "CHECKLIST.md"), "mine");
    mkdirSync(join(repo, "days"));
    const again = applyTemplates({ repo, source });
    expect(again.notOptedIn).toEqual([]);
    expect(again.kit).toEqual(["CHECKLIST.kit.md"]);
    expect(again.written).toContain("days/DAY.md");
  });
});

describe("applyTemplates and user-level commands", () => {
  beforeEach(() => {
    mkdirSync(join(source, "templates", "skills", "plan"), { recursive: true });
    writeFileSync(join(source, "templates", "skills", "plan", "SKILL.md"), "plan");
  });
  it("is written to .claude/skills/ when nothing covers it", () => {
    const repo = join(tmp, "r1");
    mkdirSync(repo);
    const r = applyTemplates({ repo, source, target: join(tmp, "claude") });
    expect(r.skipped).toEqual([]);
    expect(existsSync(join(repo, ".claude", "skills", "plan", "SKILL.md"))).toBe(true);
  });
  it("is skipped when the repo gitignores .claude/skills/", () => {
    const repo = join(tmp, "r2");
    mkdirSync(repo);
    writeFileSync(join(repo, ".gitignore"), "node_modules\n.claude/skills/\n");
    const r = applyTemplates({ repo, source, target: join(tmp, "claude") });
    expect(r.skipped).toEqual([".claude/skills/plan/SKILL.md"]);
  });
  it("is skipped when the user-level copy is current", () => {
    const target = join(tmp, "claude");
    installCommands({ target, source });
    const repo = join(tmp, "r3");
    mkdirSync(repo);
    expect(applyTemplates({ repo, source, target }).skipped).toEqual([".claude/skills/plan/SKILL.md"]);
  });
});
