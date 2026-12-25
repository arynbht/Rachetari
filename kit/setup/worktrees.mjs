#!/usr/bin/env node
// Worktree layout and ignore entries for /setup (refit plan section 3, "Worktrees",
// work package 3.3). A card's worktree is a sibling folder `<repo>.wt/<card-id>`,
// never inside the repo. Claude Code's own `.claude/worktrees/` goes in the ignore
// lists of prettier, eslint and vitest. Plain ignore files are appended to; code
// configs (eslint.config.*, vitest.config.*) are never edited: a missing entry is
// named on a checklist line for the owner. The runner's state folder `.rachetari/` goes
// in `.gitignore` (trial F7). Described in worktrees.md beside this file.
// Usage: node worktrees.mjs [<repo dir>] [--dry-run]
//        node worktrees.mjs [<repo dir>] --path <card-id>   (prints the worktree path)
// Exit: 0 all in place; 1 in place except what the checklist line names;
//       2 stopped (bad card id or repo dir).
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const IGNORE_ENTRY = ".claude/worktrees/";
const MARKER = ".claude/worktrees";
const SECTION = "hygiene";

/**
 * The main repo's folder. In a linked worktree that is not `repoDir` itself: git's
 * common dir is `<main repo>/.git`. Falls back to `repoDir` when git can't say.
 */
export function mainRepoDir(repoDir) {
  const repo = resolve(repoDir);
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd: repo,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return basename(common) === ".git" ? dirname(resolve(common)) : repo;
  } catch {
    return repo;
  }
}

/** The folder that holds a repo's worktrees: a sibling of the main repo named `<repo>.wt`. */
export function worktreeRoot(repoDir) {
  const repo = mainRepoDir(repoDir);
  return join(dirname(repo), `${basename(repo)}.wt`);
}

/** `<repo>.wt/<card-id>`. Throws on an id that isn't one plain folder name. */
export function worktreePath(repoDir, cardId) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(cardId) || cardId.includes("..")) {
    throw new Error(`not a usable card id: ${JSON.stringify(cardId)}`);
  }
  return join(worktreeRoot(repoDir), cardId);
}

const read = (file) => readFileSync(file, "utf8");
const configs = (dir, prefix) =>
  readdirSync(dir).filter((f) => f.startsWith(prefix) && /\.(?:[cm]?[jt]s)$/.test(f));

function hasPrettier(dir) {
  if (existsSync(join(dir, ".prettierignore"))) return true;
  if (readdirSync(dir).some((f) => f.startsWith(".prettierrc") || f.startsWith("prettier.config"))) return true;
  try {
    return /"prettier"/.test(read(join(dir, "package.json")));
  } catch {
    return false;
  }
}

/** Appends the entry to an ignore file (creating it); true when it wrote. */
function ensureLine(file, dryRun, entry = IGNORE_ENTRY) {
  const text = existsSync(file) ? read(file) : "";
  const bare = entry.replace(/\/$/, "");
  if (text.split(/\r?\n/).some((l) => l.trim().replace(/^\//, "") === entry || l.trim().replace(/^\//, "") === bare)) {
    return false;
  }
  if (!dryRun) {
    const lead = text === "" || text.endsWith("\n") ? "" : "\n";
    if (text === "") writeFileSync(file, `${entry}\n`);
    else appendFileSync(file, `${lead}${entry}\n`);
  }
  return true;
}

/** The runner's state folder (run.json, reports, events): never committed (trial F7). */
export const STATE_ENTRY = ".rachetari/";

/** Adds `.rachetari/` to the repo's `.gitignore` (creating it); true when it wrote. */
export function ignoreRunnerState(dir, { dryRun = false } = {}) {
  return ensureLine(join(dir, ".gitignore"), dryRun, STATE_ENTRY);
}

/**
 * Makes the ignore entries. Returns what it wrote and what the owner must add
 * to a code config.
 */
export function run(dir, { dryRun = false } = {}) {
  const wrote = [];
  const missing = [];
  if (hasPrettier(dir) && ensureLine(join(dir, ".prettierignore"), dryRun)) wrote.push(".prettierignore");
  for (const [tool, prefix, legacy] of [
    ["eslint", "eslint.config.", ".eslintignore"],
    ["vitest", "vitest.config.", undefined],
  ]) {
    const found = configs(dir, prefix);
    if (found.length === 0) {
      // Legacy eslint: a plain ignore file we may append to.
      if (legacy && existsSync(join(dir, legacy)) && ensureLine(join(dir, legacy), dryRun)) wrote.push(legacy);
      continue;
    }
    if (!found.some((f) => read(join(dir, f)).includes(MARKER))) {
      missing.push(`${tool} (${found[0]})`);
    }
  }
  return { wrote, missing };
}

/** The checklist line (hygiene) for the result, as /setup keeps it. */
export function checklistLine({ missing }) {
  if (missing.length === 0) {
    return `- [x] worktrees stay out of lint, format and test runs (${SECTION}) · check: prettier, eslint and vitest ignore \`${IGNORE_ENTRY}\``;
  }
  return `- [ ] add \`${IGNORE_ENTRY}\` to the ignore list of ${missing.join(", ")} (${SECTION}) · check: each config names \`${MARKER}\``;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const pathAt = args.indexOf("--path");
  const cardId = pathAt >= 0 ? args[pathAt + 1] : undefined;
  const positional = args.filter((a, i) => !a.startsWith("--") && i !== pathAt + 1);
  const dir = resolve(positional[0] ?? process.cwd());
  try {
    if (pathAt >= 0) {
      console.log(worktreePath(dir, cardId ?? ""));
      process.exit(0);
    }
    if (!existsSync(dir)) throw new Error(`no such folder: ${dir}`);
    console.log(`worktrees go in ${worktreeRoot(dir)} (one folder per card id)`);
    const result = run(dir, { dryRun });
    for (const f of result.wrote) console.log(`${dryRun ? "would add to" : "added to"} ${f}: ${IGNORE_ENTRY}`);
    if (result.wrote.length === 0) console.log("ignore files already have the entry or aren't used");
    const state = ignoreRunnerState(dir, { dryRun });
    console.log(state ? `${dryRun ? "would add to" : "added to"} .gitignore: ${STATE_ENTRY}` : `.gitignore already has ${STATE_ENTRY}`);
    console.log(`checklist (${SECTION}): ${checklistLine(result)}`);
    process.exit(result.missing.length ? 1 : 0);
  } catch (e) {
    console.error(`worktrees: ${e.message}`);
    process.exit(2);
  }
}
