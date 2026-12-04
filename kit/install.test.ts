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
  it("writes missing files, leaves identical ones, puts .kit beside differing ones", () => {
    const repo = join(tmp, "repo");
    mkdirSync(repo);
    expect(applyTemplates({ repo, source }).written).toEqual(["BACKLOG.md"]);
    expect(applyTemplates({ repo, source }).same).toEqual(["BACKLOG.md"]);
    writeFileSync(join(repo, "BACKLOG.md"), "mine");
    expect(applyTemplates({ repo, source }).kit).toEqual(["BACKLOG.md.kit"]);
    expect(readFileSync(join(repo, "BACKLOG.md"), "utf8")).toBe("mine");
    expect(readFileSync(join(repo, "BACKLOG.md.kit"), "utf8")).toBe("backlog");
  });
});
