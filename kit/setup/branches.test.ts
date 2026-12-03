import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { exec, githubRepo, rulesets, run } from "./branches.mjs";

const script = fileURLToPath(new URL("./branches.mjs", import.meta.url));

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]): string => {
  const r = exec("git", args, { cwd });
  if (!r.ok) throw new Error(`git ${args.join(" ")}: ${r.err}`);
  return r.out;
};

/** A clone whose origin is a local bare repo with one commit on `main`. */
function clone(config?: unknown): { work: string; origin: string } {
  const root = mkdtempSync(join(tmpdir(), "branches-"));
  dirs.push(root);
  const seed = join(root, "seed");
  git(root, "init", "-q", "-b", "main", seed);
  git(seed, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
  const origin = join(root, "origin.git");
  git(root, "clone", "-q", "--bare", seed, origin);
  const work = join(root, "work");
  git(root, "clone", "-q", origin, work);
  if (config !== undefined) writeFileSync(join(work, "rachetari.json"), JSON.stringify(config));
  return { work, origin };
}
const branchesOf = (origin: string) =>
  git(origin, "for-each-ref", "--format=%(refname:short)", "refs/heads").split(/\r?\n/).sort();

type Call = { cmd: string; args: string[]; input?: string };

/**
 * Real git against the local origin, except that origin's URL reads as a GitHub
 * one, and a fake `gh` that answers from `answers` (keyed by its args) and
 * records every call.
 */
function onGitHub(answers: Record<string, { ok: boolean; out?: string; err?: string }>) {
  const calls: Call[] = [];
  const runner = (cmd: string, args: string[], opts: { cwd?: string; input?: string } = {}) => {
    if (cmd === "git" && args.join(" ") === "remote get-url origin")
      return { ok: true, out: "git@github.com:someone/scratch.git", err: "" };
    if (cmd !== "gh") return exec(cmd, args, opts);
    calls.push({ cmd, args, input: opts.input });
    const a = answers[args.join(" ")];
    return { ok: a?.ok ?? false, out: a?.out ?? "", err: a?.err ?? `no fake for gh ${args.join(" ")}` };
  };
  return { runner, calls };
}
const PUBLIC = { ok: true, out: JSON.stringify({ private: false, owner: { login: "someone", type: "User" } }) };
const PRIVATE = { ok: true, out: JSON.stringify({ private: true, owner: { login: "someone", type: "User" } }) };
const POST = "api --method POST repos/someone/scratch/rulesets --input -";

describe("branches", () => {
  it("creates develop and staging on origin from main, and a re-run leaves them", () => {
    const { work, origin } = clone();
    const main = git(origin, "rev-parse", "main");
    const first = run(work);
    expect(first.lines).toContain(`develop: created on origin from main (${main.slice(0, 7)})`);
    expect(branchesOf(origin)).toEqual(["develop", "main", "staging"]);
    expect(git(origin, "rev-parse", "develop")).toBe(main);
    expect(git(origin, "rev-parse", "staging")).toBe(main);

    const again = run(work);
    expect(again.lines.slice(0, 2)).toEqual(["develop: already on origin", "staging: already on origin"]);
  });

  it("never moves a branch that is already there, and branches from main when develop is the default", () => {
    const { work, origin } = clone();
    git(origin, "branch", "develop", "main");
    git(origin, "symbolic-ref", "HEAD", "refs/heads/develop");
    const tree = git(origin, "rev-parse", "main^{tree}");
    const ahead = git(origin, "-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", tree, "-p", "main", "-m", "ahead");
    git(origin, "update-ref", "refs/heads/develop", ahead);

    run(work);
    expect(git(origin, "rev-parse", "develop")).toBe(ahead);
    expect(git(origin, "rev-parse", "staging")).toBe(git(origin, "rev-parse", "main"));
  });

  it("leaves staging out when rachetari.json says the repo doesn't use it", () => {
    const { work, origin } = clone({ branches: { staging: false } });
    const result = run(work);
    expect(branchesOf(origin)).toEqual(["develop", "main"]);
    expect(result.lines).toContain("staging: not used (rachetari.json branches.staging is false)");
  });

  it("creates nothing with --dry-run and says what it would do", () => {
    const { work, origin } = clone();
    const cli = spawnSync(process.execPath, [script, work, "--dry-run"], { encoding: "utf8" });
    expect(cli.stdout).toMatch(/^develop: would be created on origin from main/m);
    expect(branchesOf(origin)).toEqual(["main"]);
  });

  it("waits for a first commit on an empty origin, and creates local branches without a remote", () => {
    const root = mkdtempSync(join(tmpdir(), "branches-"));
    dirs.push(root);
    git(root, "init", "-q", "--bare", "-b", "main", "empty.git");
    git(root, "clone", "-q", "empty.git", "work");
    expect(run(join(root, "work")).lines[0]).toMatch(/^origin has no main branch yet/);

    const local = join(root, "local");
    git(root, "init", "-q", "-b", "main", local);
    git(local, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "i");
    const result = run(local);
    expect(result.status).toBe("gap");
    expect(result.lines).toContain("develop: created from main (local only: no remote)");
    expect(git(local, "branch", "--format=%(refname:short)").split(/\r?\n/).sort()).toEqual(["develop", "main", "staging"]);
  });

  it("stops on a folder that isn't a git repo", () => {
    const dir = mkdtempSync(join(tmpdir(), "branches-"));
    dirs.push(dir);
    const cli = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
    expect(cli.status).toBe(2);
    expect(cli.stdout).toMatch(/is not a git repo: nothing done/);
  });
});

describe("rulesets", () => {
  it("reads owner/name from GitHub remotes only", () => {
    expect(githubRepo("git@github.com:someone/scratch.git")).toBe("someone/scratch");
    expect(githubRepo("https://github.com/someone/scratch")).toBe("someone/scratch");
    expect(githubRepo("https://gitlab.com/someone/scratch.git")).toBeUndefined();
  });

  it("protects main, staging and develop from deletion and force-push, and gates main and staging on a PR and ci", () => {
    const [keep, gate] = rulesets("main", true);
    expect(keep.conditions.ref_name.include).toEqual(["refs/heads/main", "refs/heads/staging", "refs/heads/develop"]);
    expect(keep.rules.map((r: { type: string }) => r.type)).toEqual(["deletion", "non_fast_forward"]);
    expect(gate.conditions.ref_name.include).toEqual(["refs/heads/main", "refs/heads/staging"]);
    expect(gate.rules.map((r: { type: string }) => r.type)).toEqual(["pull_request", "required_status_checks"]);
    expect(JSON.stringify(gate)).toContain('"required_status_checks":[{"context":"ci"}]');
    expect(rulesets("main", false)[1].conditions.ref_name.include).toEqual(["refs/heads/main"]);
  });

  it("applies both on a public repo, and only the missing one on a re-run", () => {
    const { work } = clone();
    const { runner, calls } = onGitHub({
      "api repos/someone/scratch": PUBLIC,
      "api repos/someone/scratch/rulesets --paginate": { ok: true, out: "[]" },
      [POST]: { ok: true, out: "{}" },
    });
    const result = run(work, { run: runner });
    expect(result.status).toBe("ok");
    const posted = calls.filter((c) => c.args.join(" ") === POST).map((c) => JSON.parse(c.input!));
    expect(posted).toEqual(rulesets("main", true));
    expect(result.lines.at(-1)).toMatch(/^checklist \(hygiene\): - \[x\] `repo.branch-protection` main, staging, develop /);

    const second = onGitHub({
      "api repos/someone/scratch": PUBLIC,
      "api repos/someone/scratch/rulesets --paginate": { ok: true, out: JSON.stringify([{ name: "rachetari: no deletion or force-push" }]) },
      [POST]: { ok: true, out: "{}" },
    });
    const again = run(work, { run: second.runner });
    expect(again.lines).toContain('ruleset "rachetari: no deletion or force-push": already there, left as it is');
    expect(second.calls.filter((c) => c.args.join(" ") === POST).map((c) => JSON.parse(c.input!).name)).toEqual(["rachetari: PR and green ci"]);
  });

  it("applies nothing on a private repo on GitHub Free, and the checklist line names the gap", () => {
    const { work } = clone();
    const { runner, calls } = onGitHub({
      "api repos/someone/scratch": PRIVATE,
      "api user": { ok: true, out: JSON.stringify({ login: "someone", plan: { name: "free" } }) },
    });
    const result = run(work, { run: runner });
    expect(result.status).toBe("gap");
    expect(calls.some((c) => c.args.includes("POST"))).toBe(false);
    expect(result.lines.at(-1)).toMatch(/- \[ \] `repo.branch-protection` .*\(not enforced: a private repo on GitHub Free/);
  });

  it("falls back when GitHub refuses a ruleset or gh can't read the repo", () => {
    const { work } = clone();
    const refused = onGitHub({
      "api repos/someone/scratch": PRIVATE,
      "api user": { ok: true, out: JSON.stringify({ login: "someone", plan: { name: "pro" } }) },
      "api repos/someone/scratch/rulesets --paginate": { ok: true, out: "[]" },
      [POST]: { ok: false, err: "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)" },
    });
    const result = run(work, { run: refused.runner });
    expect(result.status).toBe("gap");
    expect(result.lines).toContain('rulesets not in place: GitHub refused ruleset "rachetari: no deletion or force-push" (gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403))');

    const noGh = onGitHub({});
    expect(run(work, { run: noGh.runner }).lines.at(-2)).toMatch(/^rulesets not in place: gh can't read someone\/scratch/);
  });

  it("applies nothing with --dry-run and leaves the checklist line unchecked", () => {
    const { work } = clone();
    const { runner, calls } = onGitHub({
      "api repos/someone/scratch": PUBLIC,
      "api repos/someone/scratch/rulesets --paginate": { ok: true, out: "[]" },
    });
    const result = run(work, { dryRun: true, run: runner });
    expect(calls.some((c) => c.args.includes("POST"))).toBe(false);
    expect(result.lines).toContain('ruleset "rachetari: PR and green ci": would be applied');
    expect(result.lines.at(-1)).toMatch(/- \[ \] unchecked: `repo.branch-protection` .*dry run/);
  });
});
