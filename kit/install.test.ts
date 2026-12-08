import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { STAMP, applyTemplates, check, defaultTarget, install, installDir } from "./install.mjs";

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
    mkdirSync(repo);
    const r = applyTemplates({ repo });
    expect(r.written).toEqual(
      expect.arrayContaining(["days/DAY.md", ".claude/skills/plan/SKILL.md", ".claude/skills/plan/plan.mjs"]),
    );
  });
});
