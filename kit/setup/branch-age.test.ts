import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { branchAge, integrationBranch, warning } from "./templates/skills/pickup/branch-age.mjs";

const script = fileURLToPath(new URL("./templates/skills/pickup/branch-age.mjs", import.meta.url));
const NOW = Date.parse("2026-12-21T12:00:00Z");

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" });

function commit(cwd: string, file: string, date: string): void {
  writeFileSync(join(cwd, file), file + date);
  git(cwd, "add", file);
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", file], {
    cwd,
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

function repo(...branches: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "age-"));
  dirs.push(dir);
  git(dir, "init", "-q", "-b", "main");
  commit(dir, "start.txt", "2026-12-01T10:00:00Z");
  for (const b of branches) git(dir, "branch", b);
  return dir;
}

describe("integrationBranch", () => {
  it("takes rachetari.json integration first, then develop, then the default branch", () => {
    const dir = repo("develop", "trunk");
    expect(integrationBranch(dir)).toMatchObject({ name: "develop", ref: "develop", source: "develop" });
    writeFileSync(join(dir, "rachetari.json"), JSON.stringify({ integration: "trunk" }));
    expect(integrationBranch(dir)).toMatchObject({ name: "trunk", source: "rachetari.json" });
    expect(integrationBranch(repo())).toMatchObject({ name: "main", source: "default branch" });
  });

  it("finds nothing when rachetari.json names a branch that doesn't exist", () => {
    const dir = repo("develop");
    writeFileSync(join(dir, "rachetari.json"), JSON.stringify({ integration: "nope" }));
    expect(integrationBranch(dir)).toBeUndefined();
  });

  it("prefers the remote branch to a stale local one", () => {
    const origin = repo("develop");
    const clone = `${origin}-clone`;
    dirs.push(clone);
    git(tmpdir(), "clone", "-q", origin, clone);
    expect(integrationBranch(clone)).toMatchObject({ name: "develop", ref: "origin/develop" });
  });
});

describe("branchAge and warning", () => {
  it("counts commits ahead and dates the oldest by author time", () => {
    const dir = repo("develop");
    git(dir, "checkout", "-q", "-b", "refit/x");
    commit(dir, "a.txt", "2026-12-19T12:00:00Z");
    commit(dir, "b.txt", "2026-12-21T11:00:00Z");
    const age = branchAge(dir, { now: NOW });
    expect(age).toMatchObject({ branch: "refit/x", ahead: 2, ageHours: 48 });
    expect(warning(age, false)).toMatch(/refit\/x: its first commit is 2 day\(s\) old, with no open PR/);
    expect(warning(age, true)).toBeUndefined();
    expect(warning(age, undefined)).toMatch(/gh could not check/);
  });

  it("warns at 10 commits ahead even when the branch is young", () => {
    const dir = repo("develop");
    git(dir, "checkout", "-q", "-b", "refit/long");
    for (let i = 0; i < 10; i++) commit(dir, `f${i}.txt`, "2026-12-21T11:00:00Z");
    const age = branchAge(dir, { now: NOW });
    expect(age.ahead).toBe(10);
    expect(warning(age, false)).toMatch(/10 commits ahead of develop/);
  });

  it("stays quiet for a young short branch and on the integration branch itself", () => {
    const dir = repo("develop");
    git(dir, "checkout", "-q", "-b", "refit/small");
    commit(dir, "a.txt", "2026-12-21T10:00:00Z");
    expect(warning(branchAge(dir, { now: NOW }), false)).toBeUndefined();
    git(dir, "checkout", "-q", "develop");
    commit(dir, "old.txt", "2026-12-01T11:00:00Z");
    expect(warning(branchAge(dir, { now: NOW }), false)).toBeUndefined();
  });
});

describe("branch-age.mjs (cli)", () => {
  it("exits 1 with a WARNING line for an old branch, 0 for a fresh one", () => {
    const dir = repo("develop");
    git(dir, "checkout", "-q", "-b", "refit/old");
    commit(dir, "a.txt", "2026-12-01T11:00:00Z");
    const old = spawnSync(process.execPath, [script, dir, "--no-gh"], { encoding: "utf8" });
    expect(old.status).toBe(1);
    expect(old.stdout).toMatch(/^WARNING branch refit\/old: its first commit is \d+ day\(s\) old/);
    git(dir, "checkout", "-q", "develop");
    const ok = spawnSync(process.execPath, [script, dir, "--no-gh"], { encoding: "utf8" });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toMatch(/0 commit\(s\) ahead of develop \(develop\).*ok/);
  });

  it("exits 2 outside a git repo", () => {
    const dir = mkdtempSync(join(tmpdir(), "age-none-"));
    dirs.push(dir);
    const r = spawnSync(process.execPath, [script, dir, "--no-gh"], {
      encoding: "utf8",
      env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() },
    });
    expect(r.status).toBe(2);
  });
});

describe("the skills that run it", () => {
  it.each([
    ["pickup", '"${CLAUDE_SKILL_DIR}/branch-age.mjs"'],
    ["handoff", '"${CLAUDE_SKILL_DIR}/../pickup/branch-age.mjs"'],
  ])("/%s names the helper where it is installed", (skill, call) => {
    const text = readFileSync(new URL(`./templates/skills/${skill}/SKILL.md`, import.meta.url), "utf8");
    expect(text).toContain(`node ${call}`);
    expect(existsSync(script)).toBe(true);
  });
});
