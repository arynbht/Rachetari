import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { checklistLine, ignoreRunnerState, run, worktreePath, worktreeRoot } from "./worktrees.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function repo(files: Record<string, string>): string {
  // On Windows tmpdir() can be a short name (RUNNER~1) that git reports in full.
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "wt-"));
  dirs.push(root);
  const dir = join(root, "proj");
  mkdirSync(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe("layout", () => {
  it("puts worktrees in a sibling folder, never inside the repo", () => {
    const dir = repo({});
    const p = worktreePath(dir, "T-0045");
    expect(worktreeRoot(dir)).toBe(join(dirname(dir), "proj.wt"));
    expect(basename(p)).toBe("T-0045");
    expect(p.startsWith(dir + "/") || p.startsWith(dir + "\\")).toBe(false);
  });
  it("names the folder after the main repo when run from a linked worktree", () => {
    const dir = repo({});
    const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, stdio: "ignore" });
    git(dir, "init", "-q");
    git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x");
    const linked = join(dirname(dir), "proj.wt", "setup.wt");
    git(dir, "worktree", "add", "-q", linked, "-b", "side");
    expect(worktreeRoot(linked)).toBe(join(dirname(dir), "proj.wt"));
    expect(worktreePath(linked, "T-1")).toBe(join(dirname(dir), "proj.wt", "T-1"));
  });
  it("rejects ids that escape the folder", () => {
    const dir = repo({});
    for (const id of ["", "..", "../x", "a/b", "a\b"]) expect(() => worktreePath(dir, id)).toThrow();
  });
});

describe("ignore entries", () => {
  it("appends to .prettierignore once and keeps its lines", () => {
    const dir = repo({ ".prettierignore": "dist" });
    expect(run(dir).wrote).toEqual([".prettierignore"]);
    expect(readFileSync(join(dir, ".prettierignore"), "utf8")).toBe("dist\n.claude/worktrees/\n");
    expect(run(dir).wrote).toEqual([]);
  });
  it("creates .prettierignore when prettier is configured", () => {
    const dir = repo({ ".prettierrc.json": "{}" });
    run(dir);
    expect(readFileSync(join(dir, ".prettierignore"), "utf8")).toBe(".claude/worktrees/\n");
  });
  it("skips prettier when the repo doesn't use it", () => {
    const dir = repo({});
    expect(run(dir)).toEqual({ wrote: [], missing: [] });
  });
  it("dry run writes nothing", () => {
    const dir = repo({ ".prettierignore": "dist\n" });
    expect(run(dir, { dryRun: true }).wrote).toEqual([".prettierignore"]);
    expect(readFileSync(join(dir, ".prettierignore"), "utf8")).toBe("dist\n");
  });
  it("never edits code configs, and names the ones missing the entry", () => {
    const dir = repo({
      "eslint.config.js": "export default [];",
      "vitest.config.ts": 'export default { test: { exclude: [".claude/worktrees/**"] } };',
    });
    const r = run(dir);
    expect(r.missing).toEqual(["eslint (eslint.config.js)"]);
    expect(readFileSync(join(dir, "eslint.config.js"), "utf8")).toBe("export default [];");
    expect(checklistLine(r)).toContain("- [ ] add `.claude/worktrees/` to the ignore list of eslint");
    expect(checklistLine({ missing: [] })).toContain("- [x]");
  });
  it("appends to a legacy .eslintignore", () => {
    const dir = repo({ ".eslintignore": "dist\n" });
    expect(run(dir).wrote).toEqual([".eslintignore"]);
  });
});

describe("runner state stays out of git (trial F7)", () => {
  it("adds .rachetari/ to .gitignore once, keeping its lines", () => {
    const dir = repo({ ".gitignore": "node_modules/" });
    expect(ignoreRunnerState(dir)).toBe(true);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe("node_modules/\n.rachetari/\n");
    expect(ignoreRunnerState(dir)).toBe(false);
  });
  it("creates .gitignore when there is none, and accepts an existing /.rachetari line", () => {
    const dir = repo({});
    ignoreRunnerState(dir);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe(".rachetari/\n");
    const other = repo({ ".gitignore": "/.rachetari\n" });
    expect(ignoreRunnerState(other)).toBe(false);
  });
  it("dry run writes nothing", () => {
    const dir = repo({ ".gitignore": "dist\n" });
    expect(ignoreRunnerState(dir, { dryRun: true })).toBe(true);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe("dist\n");
  });
});
