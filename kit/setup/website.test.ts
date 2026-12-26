import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { parseChecklist } from "../../apps/desktop/src/main/kit/parse";

import { findWebsite, websiteLines } from "./website.mjs";

const script = fileURLToPath(new URL("./website.mjs", import.meta.url));
const template = fileURLToPath(new URL("./templates/CHECKLIST.md", import.meta.url));
const LINES = Object.values(websiteLines()).flat();

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function repo(files: Record<string, object | string>): string {
  const dir = mkdtempSync(join(tmpdir(), "website-"));
  dirs.push(dir);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), typeof body === "string" ? body : JSON.stringify(body));
  }
  return dir;
}
function site(): string {
  const dir = repo({ "package.json": { private: true, dependencies: { next: "15" } } });
  cpSync(template, join(dir, "CHECKLIST.md"));
  return dir;
}
const run = (dir: string, ...flags: string[]) =>
  spawnSync(process.execPath, [script, ...flags, dir], { encoding: "utf8" });
const checklist = (dir: string) => readFileSync(join(dir, "CHECKLIST.md"), "utf8");
const edit = (dir: string, from: string, to: string) =>
  writeFileSync(join(dir, "CHECKLIST.md"), checklist(dir).replace(from, to));

describe("findWebsite", () => {
  it("finds a web framework at the root or in a workspace folder", () => {
    expect(findWebsite(repo({ "package.json": { dependencies: { next: "15" } } }))).toEqual({ at: ".", by: "next" });
    const mono = repo({
      "package.json": { private: true },
      "packages/core/package.json": { exports: "./a.js" },
      "apps/web/package.json": { private: true, devDependencies: { "@sveltejs/kit": "2" } },
    });
    expect(findWebsite(mono)).toEqual({ at: "apps/web", by: "@sveltejs/kit" });
  });

  it("finds a site with no web framework: plain HTML, a Vite app, Hugo, Jekyll", () => {
    expect(findWebsite(repo({ "index.html": "" }))?.by).toBe("index.html");
    expect(findWebsite(repo({ "web/index.html": "", "web/package.json": { private: true, devDependencies: { vite: "6" } } }))).toEqual({
      at: "web",
      by: "index.html",
    });
    expect(findWebsite(repo({ "hugo.toml": "" }))?.by).toBe("hugo.toml");
    expect(findWebsite(repo({ "docs/_config.yml": "" }))).toEqual({ at: "docs", by: "_config.yml" });
  });

  it("finds none in a library, a command-line tool, an API or a desktop app", () => {
    const none = [
      {},
      { "package.json": { exports: "./a.js", devDependencies: { next: "15", vite: "6" } }, "index.html": "" },
      { "package.json": { bin: "./cli.js" } },
      { "package.json": { private: true, dependencies: { express: "5" } } },
      { "apps/desktop/package.json": { private: true, devDependencies: { electron: "39" } }, "apps/desktop/index.html": "" },
      { "node_modules/next/package.json": { dependencies: { next: "15" } }, "examples/site/index.html": "" },
    ];
    for (const files of none) expect(findWebsite(repo(files)), JSON.stringify(files)).toBeUndefined();
  });
});

describe("the website lines", () => {
  it("shows every line in Health under one of the fifteen sections, with a stage and a check", () => {
    const dir = site();
    expect(run(dir).status).toBe(0);
    const { groups } = parseChecklist(checklist(dir));
    expect(groups.map((g) => g.name)).toEqual(parseChecklist(readFileSync(template, "utf8")).groups.map((g) => g.name));
    expect(groups).toHaveLength(15);
    const shown = groups.flatMap((g) => g.lines);
    expect(shown).toHaveLength(LINES.length);
    for (const line of shown) {
      expect(line).toMatchObject({ status: "unchecked", id: expect.stringMatching(/^web\./), check: expect.any(String) });
      expect(["foundation", "building", "hardening", "live"]).toContain(line.stage);
    }
    expect(new Set(shown.map((l) => l.id)).size).toBe(LINES.length);
  });

  it("changes nothing on a second run, and keeps a line I ticked, dropped or wrote", () => {
    const dir = site();
    edit(dir, "## ux\n", "## ux\n\n- [x] mine · stage: building · check: `mine`\n");
    run(dir);
    edit(dir, "- [ ] unchecked: `web.titles`", "- [x] `web.titles`");
    edit(dir, LINES.find((l) => l.includes("`web.structured-data`"))!, "- n/a: `web.structured-data` nothing to mark up");
    const mine = checklist(dir);
    expect(mine).toContain("- [x] mine");
    expect(run(dir).stdout).toContain("0 website line(s) added");
    expect(checklist(dir)).toBe(mine);
  });

  it("takes the n/a off a section that now has lines, so they show", () => {
    const dir = site();
    edit(dir, "## ux\n", "## ux\n\n- n/a: no screens\n");
    run(dir);
    const ux = parseChecklist(checklist(dir)).groups.find((g) => g.name === "ux");
    expect(ux?.na).toBeNull();
    expect(ux?.lines.length).toBeGreaterThan(0);
  });

  it("--private takes them out and stops a re-run adding them; --public brings them back", () => {
    const dir = site();
    edit(dir, "## product\n", "## product\n\n- n/a: a side project\n");
    run(dir);
    run(dir, "--private");
    expect(checklist(dir).match(/`web\./g)).toHaveLength(1);
    const none = checklist(dir);
    expect(run(dir).stdout).toContain("no public pages");
    expect(checklist(dir)).toBe(none);
    run(dir, "--public");
    expect(checklist(dir).match(/`web\./g)).toHaveLength(LINES.length);
    expect(checklist(dir)).not.toContain("web.public");
  });

  it("keeps Windows line endings", () => {
    const dir = site();
    writeFileSync(join(dir, "CHECKLIST.md"), checklist(dir).replace(/\n/g, "\r\n"));
    run(dir);
    expect(checklist(dir)).not.toMatch(/[^\r]\n/);
  });

  it("writes nothing on a dry run, without a checklist, or in one with other sections", () => {
    const dir = site();
    const before = checklist(dir);
    expect(run(dir, "--dry-run").stdout).toContain("website: next in .");
    expect(checklist(dir)).toBe(before);
    writeFileSync(join(dir, "CHECKLIST.md"), "# Theirs\n");
    expect(run(dir).status).toBe(1);
    expect(run(dir, "--private").status).toBe(1);
    expect(checklist(dir)).toBe("# Theirs\n");
    rmSync(join(dir, "CHECKLIST.md"));
    expect(run(dir).status).toBe(1);
    expect(run(dir, "--public", "--private").status).toBe(2);
  });
});
