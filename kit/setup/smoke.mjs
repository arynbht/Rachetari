#!/usr/bin/env node
// Smoke test for /setup (refit work package 3.9, Gate 3). Builds two scratch repos in the
// OS temp folder, one empty and one existing (with code), and runs the setup steps on each
// the way kit/setup/SKILL.md says, by script: the empty repo gets the default install with
// the trunk flow, the existing one the develop flow and every scripted opt-in. It times the
// run and checks that nothing that was already there was overwritten (hash before and after).
//
// Scratch only: no GitHub repo is created. The "remote" is a local `git clone --bare`
// fixture, so real GitHub rulesets and real CI minutes are NOT exercised: the branches
// script reports its ruleset gap, and CI minutes come from ci-template.mjs's estimator.
// RACHETARI_HOME points into the scratch folder: the real ~/.rachetari and ~/.claude are
// never written.
//
// Usage: node smoke.mjs [--keep]
// Exit: 0 every check passed; 1 a check failed.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { DEFAULT_MINUTES_PER_RUN, estimateMinutes } from "./ci-template.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const TEMPLATES = join(HERE, "templates");
export const MAX_MINUTES = 15;
export const MAX_CI_MINUTES = 5;
// Files /setup may append to; everything else that existed must be byte-identical.
const APPEND_ONLY = [".gitattributes", ".prettierignore"];

const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Relative path -> hash for every file under `dir`, skipping .git. */
export function snapshot(dir) {
  const out = {};
  for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const rel = relative(dir, join(e.parentPath, e.name)).split("\\").join("/");
    if (rel === ".git" || rel.startsWith(".git/")) continue;
    out[rel] = sha(join(dir, rel));
  }
  return out;
}

const gitEnv = {
  GIT_AUTHOR_NAME: "smoke",
  GIT_AUTHOR_EMAIL: "smoke@example.invalid",
  GIT_COMMITTER_NAME: "smoke",
  GIT_COMMITTER_EMAIL: "smoke@example.invalid",
};

export function sh(cmd, args, cwd, env) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", windowsHide: true, env: { ...process.env, ...gitEnv, ...env } });
  return { code: r.status, out: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() };
}

export function write(root, rel, text) {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
}

/** The fixtures: a repo with a README only, and one with code and files of its own. */
export function seed(kind, dir) {
  write(dir, "README.md", `# scratch ${kind}\n`);
  if (kind !== "existing") return;
  const pkg = { name: "scratch", scripts: { test: "node --test", lint: "echo lint", deploy: "echo deploy" } };
  write(dir, "package.json", `${JSON.stringify(pkg, null, 2)}\n`);
  write(dir, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  write(dir, "src/index.js", "export const add = (a, b) => a + b;\n");
  write(dir, "CLAUDE.md", "# Their own rules\nKeep it small.\n");
  write(dir, "BACKLOG.md", "# Their backlog\n- fix the thing\n");
  write(dir, "CHECKLIST.md", "# Their checklist\n");
  const cfg = { version: 1, branches: { staging: false }, custom: "mine" };
  write(dir, "rachetari.json", `${JSON.stringify(cfg, null, 2)}\n`);
  write(dir, ".prettierignore", "dist/\n");
  write(dir, ".gitattributes", "* text=auto\n");
  write(dir, ".github/workflows/build.yml", "name: build\non: push\njobs:\n  b:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n");
  write(dir, ".claude/skills/done/comment-report.mjs", "// theirs\n");
}

/** Write-or-keep: missing is written, identical is left, different goes beside as name.kit.ext. */
function place(from, to) {
  if (!existsSync(to)) {
    mkdirSync(dirname(to), { recursive: true });
    cpSync(from, to);
  } else if (sha(from) !== sha(to)) {
    const dot = to.lastIndexOf(".");
    cpSync(from, `${to.slice(0, dot)}.kit${to.slice(dot)}`);
  }
}

function placeDir(from, to) {
  for (const e of readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const rel = relative(from, join(e.parentPath, e.name));
    place(join(from, rel), join(to, rel));
  }
}

/** The file-writing part of SKILL.md step 2, the default install (the part a script can do). */
export function writeKit(repo) {
  place(join(TEMPLATES, "BACKLOG.md"), join(repo, "BACKLOG.md"));
  place(join(TEMPLATES, "CARD.md"), join(repo, "cards", "TEMPLATE.md"));
  write(repo, "cards/done/.gitkeep", "");
  placeDir(join(TEMPLATES, "skills"), join(repo, ".claude", "skills"));
  for (const role of ["builder", "reviewer"])
    place(join(TEMPLATES, "agents", `${role}.md`), join(repo, ".claude", "agents", `rachetari-${role}.md`));
  const ga = join(repo, ".gitattributes");
  const line = "BACKLOG.md merge=union";
  const have = existsSync(ga) ? readFileSync(ga, "utf8") : "";
  if (!have.split(/\r?\n/).includes(line)) writeFileSync(ga, `${have}${have && !have.endsWith("\n") ? "\n" : ""}${line}\n`);
}

/** The files of the scripted file opt-ins: the day and night folders. */
export function writeOptIns(repo) {
  place(join(TEMPLATES, "days", "DAY.md"), join(repo, "days", "DAY.md"));
  write(repo, "nights/.gitkeep", "");
}

/** The trunk branch flow: the two keys SKILL.md step 2 adds to rachetari.json by hand. */
export function chooseTrunk(repo) {
  const file = join(repo, "rachetari.json");
  const config = JSON.parse(readFileSync(file, "utf8"));
  config.integration = "main";
  config.branches = { ...config.branches, staging: false };
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
}

/** The default install's scripts (SKILL.md step 2). */
export const STEPS = [
  ["rachetari-json.mjs", [], [0]],
  ["worktrees.mjs", [], [0, 1]],
];

/** The scripted part of the safety floor, which every install gets after its opt-ins. */
const FLOOR_STEPS = [
  ["ci-template.mjs", [], [0, 1]], // 1 = no known stack (an empty repo)
];

/** The scripted opt-ins, in the order of SKILL.md's "Opt-ins". */
export const OPT_IN_STEPS = [
  ["branches.mjs", [], [0, 1]], // 1 = ruleset gap: a local remote isn't GitHub
  ["cd-template.mjs", [], [0]],
  ["baseline.mjs", ["--if-missing", "--idle-ms", "300"], [0]],
];

/** What each scratch repo picks: the empty one the default with trunk, the existing one everything. */
const PICKS = { empty: { trunk: true, optIns: false }, existing: { trunk: false, optIns: true } };

/** Runs one scratch repo through the setup steps. Returns its report lines and failures. */
function setupRepo(kind, root, home) {
  const fails = [];
  const lines = [];
  const check = (ok, msg) => {
    lines.push(`  ${ok ? "ok  " : "FAIL"} ${msg}`);
    if (!ok) fails.push(`${kind}: ${msg}`);
  };
  const repo = join(root, kind);
  const remote = join(root, `${kind}-remote.git`);
  const env = { RACHETARI_HOME: home };
  const node = (script, ...args) => sh(process.execPath, [join(HERE, script), ...args], repo, env);
  const apply = () => sh(process.execPath, [join(HERE, "..", "install.mjs"), "--apply", repo], repo, env);

  mkdirSync(repo, { recursive: true });
  seed(kind, repo);
  sh("git", ["init", "-q", "-b", "main"], repo);
  sh("git", ["add", "-A"], repo);
  sh("git", ["commit", "-q", "-m", "seed"], repo);
  // A bare clone as the remote; main is never pushed.
  sh("git", ["clone", "-q", "--bare", repo, remote], root);
  sh("git", ["remote", "add", "origin", remote], repo);
  const before = snapshot(repo);
  lines.push(`${kind} repo (${Object.keys(before).length} files before)`);

  const { trunk, optIns } = PICKS[kind];
  const steps = [...STEPS, ...(optIns ? OPT_IN_STEPS : []), ...FLOOR_STEPS];
  lines.push(`  picks: ${trunk ? "trunk" : "develop flow"}, ${optIns ? "every scripted opt-in" : "no opt-ins"}`);
  const install = (report) => {
    writeKit(repo);
    for (const [script, args, okCodes] of steps) {
      const r = node(script, ...args);
      // Only on the first pass: the re-run checks that the script keeps the two keys.
      if (script === "rachetari-json.mjs" && trunk && report) chooseTrunk(repo);
      if (!report) continue;
      check(okCodes.includes(r.code), `${script} exit ${r.code}`);
      for (const l of r.out.split(/\r?\n/).slice(0, 3)) lines.push(`       ${l.slice(0, 150)}`);
    }
    if (optIns) writeOptIns(repo);
    place(join(TEMPLATES, "CHECKLIST.md"), join(repo, "CHECKLIST.md"));
  };

  sh("git", ["switch", "-q", "-c", "chore/kit-setup"], repo);
  install(true);
  const applied = apply();
  check(applied.code === 0, `install.mjs --apply exit ${applied.code}`);
  lines.push(`       ${applied.out.slice(0, 200)}`);
  sh("git", ["add", "-A"], repo);
  const commit = sh("git", ["commit", "-q", "-m", "chore(kit): set up the direction kit"], repo);
  check(commit.code === 0, "committed on chore/kit-setup");

  const heads = sh("git", ["ls-remote", "--heads", remote], repo).out;
  if (trunk) {
    check(!/refs\/heads\/(develop|staging)$/m.test(heads), "trunk: no develop or staging on the local remote");
    const j = JSON.parse(readFileSync(join(repo, "rachetari.json"), "utf8"));
    check(j.integration === "main" && j.branches?.staging === false, "trunk: rachetari.json has integration main, staging false");
  } else check(/refs\/heads\/develop$/m.test(heads), "develop exists on the local remote");
  check(existsSync(join(repo, "CHECKLIST.md")), "the safety floor's checklist is there");
  if (kind !== "empty") check(existsSync(join(repo, ".github/semgrep.yml")), "the code scan's rules are there");
  if (!optIns) {
    const extra = ["days", "nights", "skills"].filter((f) => existsSync(join(repo, f)));
    check(extra.length === 0, `default install writes no opt-in files (found: ${extra.join(", ") || "none"})`);
    check(!existsSync(join(home, "machine.json")), "default install writes no machine baseline");
  }
  check(sh("git", ["rev-parse", "main"], repo).out === sh("git", ["rev-parse", "main"], remote).out, "main untouched on the remote");

  // Nothing pre-existing was overwritten.
  const after = snapshot(repo);
  const changed = Object.keys(before).filter((f) => after[f] !== before[f]);
  const bad = changed.filter((f) => !APPEND_ONLY.includes(f) && f !== "rachetari.json");
  check(bad.length === 0, `no pre-existing file overwritten (${Object.keys(before).length} hashed; changed: ${bad.join(", ") || "none"})`);
  for (const f of APPEND_ONLY.filter((x) => before[x])) {
    const was = sh("git", ["show", `main:${f}`], repo).out;
    check(readFileSync(join(repo, f), "utf8").startsWith(was), `${f} only appended to`);
  }
  if (before["rachetari.json"]) {
    const j = JSON.parse(readFileSync(join(repo, "rachetari.json"), "utf8"));
    check(j.custom === "mine" && j.branches?.staging === false, "rachetari.json kept the owner's values");
  }
  const beside = Object.keys(after).filter((f) => !before[f] && /\.kit(\.|$)/.test(f));
  lines.push(`  kit copies placed beside theirs: ${beside.join(", ") || "none"}`);

  // Safe to re-run: a second pass changes nothing.
  const first = snapshot(repo);
  install(false);
  apply();
  const second = snapshot(repo);
  const drift = Object.keys({ ...first, ...second }).filter((f) => first[f] !== second[f]);
  check(drift.length === 0, `re-run changes nothing (drift: ${drift.join(", ") || "none"})`);

  // CI: the first PR is one run of the generated job.
  const wf = existsSync(join(repo, ".github/workflows/ci.yml")) ? "ci.yml" : "ci.kit.yml";
  const wrote = existsSync(join(repo, ".github/workflows", wf));
  // An empty repo has no stack, so no CI template: it runs 0 minutes until it has code.
  check(wrote === optIns, wrote ? `.github/workflows/${wf} written` : "no CI template: not picked (the default install)");
  const e = estimateMinutes();
  check(
    DEFAULT_MINUTES_PER_RUN <= MAX_CI_MINUTES,
    `first PR CI estimate ${DEFAULT_MINUTES_PER_RUN} billed min (limit ${MAX_CI_MINUTES}); a month at 2 PRs a day: ${e.minutes} min, ${e.percent.toFixed(0)}% of the allowance`,
  );
  return { lines, fails };
}

/** A website and a library, each with a new checklist: only the website gets the website lines. */
function checklistLines(root) {
  const lines = ["website lines"];
  const fails = [];
  const kinds = {
    website: { name: "site", private: true, dependencies: { astro: "5" } },
    library: { name: "lib", exports: "./index.js", devDependencies: { typescript: "5" } },
  };
  for (const [kind, pkg] of Object.entries(kinds)) {
    const repo = join(root, `checklist-${kind}`);
    write(repo, "package.json", `${JSON.stringify(pkg)}\n`);
    place(join(TEMPLATES, "CHECKLIST.md"), join(repo, "CHECKLIST.md"));
    const r = sh(process.execPath, [join(HERE, "website.mjs")], repo);
    const text = readFileSync(join(repo, "CHECKLIST.md"), "utf8");
    const added = text.match(/`web\./g)?.length ?? 0;
    const sections = text.match(/^## /gm).length;
    const ok = r.code === 0 && sections === 15 && (kind === "website" ? added > 0 : added === 0);
    lines.push(`  ${ok ? "ok  " : "FAIL"} ${kind}: ${added} added, ${sections} sections, exit ${r.code}`);
    if (!ok) fails.push(`website lines: ${kind}`);
  }
  return { lines, fails };
}

/** Runs the whole smoke test. Returns { ok, ms, lines, root }. */
export function smoke({ keep = false } = {}) {
  const started = Date.now();
  const root = mkdtempSync(join(tmpdir(), "rachetari-smoke-"));
  const home = join(root, "home");
  mkdirSync(home);
  const lines = [`scratch root: ${root}`];
  const fails = [];
  try {
    for (const kind of ["empty", "existing"]) {
      const r = setupRepo(kind, root, home);
      lines.push(...r.lines);
      fails.push(...r.fails);
    }
    const web = checklistLines(root);
    lines.push(...web.lines);
    fails.push(...web.fails);
  } finally {
    if (!keep) rmSync(root, { recursive: true, force: true });
  }
  const ms = Date.now() - started;
  const fast = ms < MAX_MINUTES * 60_000;
  if (!fast) fails.push(`took ${ms} ms, limit ${MAX_MINUTES} min`);
  lines.push(`time: ${(ms / 1000).toFixed(1)} s (limit ${MAX_MINUTES} min): ${fast ? "ok" : "FAIL"}`);
  lines.push(fails.length ? `FAILED:\n${fails.map((f) => `  ${f}`).join("\n")}` : "all checks passed");
  lines.push(
    "Not covered here: real GitHub (see smoke-github.mjs), the questions and the unscripted opt-ins of SKILL.md (filling the checklist, floorplan, skills library, fit files).",
  );
  return { ok: fails.length === 0, ms, lines, root };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = smoke({ keep: process.argv.includes("--keep") });
  for (const l of r.lines) console.log(l);
  process.exitCode = r.ok ? 0 : 1;
}
