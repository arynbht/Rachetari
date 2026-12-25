#!/usr/bin/env node
// Whether the current branch has grown too old or too long to merge small: more than a
// day since its first commit, or about 10 commits ahead of the integration branch, with
// no open PR. Used by /pickup and /handoff. Reads git, and asks `gh` for an open PR
// unless --no-gh; writes nothing and fetches nothing.
// Usage: node branch-age.mjs [<repo dir>] [--no-gh]
// The integration branch is rachetari.json `integration` when set, else `develop` if it
// exists, else the remote's default branch (origin/HEAD), else main or master.
// Exit: 0 nothing to warn about; 1 a warning was printed; 2 not a git repo or no
// integration branch found.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_AGE_HOURS = 24;
export const MAX_COMMITS = 10;

const git = (cwd, args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const tryGit = (cwd, args) => {
  try {
    return git(cwd, args);
  } catch {
    return undefined;
  }
};

const refExists = (cwd, ref) => tryGit(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]) !== undefined;

/** The ref to compare against: the remote branch when there is one, else the local one. */
function resolveBranch(cwd, name, remote) {
  for (const ref of [`${remote}/${name}`, name]) if (refExists(cwd, ref)) return ref;
  return undefined;
}

function configuredIntegration(cwd) {
  const file = join(cwd, "rachetari.json");
  if (!existsSync(file)) return undefined;
  try {
    const value = JSON.parse(readFileSync(file, "utf8"))?.integration;
    return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
  } catch {
    return undefined;
  }
}

/** { name, ref, source } of the integration branch, or undefined when none is found. */
export function integrationBranch(cwd, remote = "origin") {
  const configured = configuredIntegration(cwd);
  if (configured) {
    const ref = resolveBranch(cwd, configured, remote);
    return ref ? { name: configured, ref, source: "rachetari.json" } : undefined;
  }
  const develop = resolveBranch(cwd, "develop", remote);
  if (develop) return { name: "develop", ref: develop, source: "develop" };
  const head = tryGit(cwd, ["symbolic-ref", "--quiet", "--short", `refs/remotes/${remote}/HEAD`]);
  if (head) return { name: head.slice(remote.length + 1), ref: head, source: "default branch" };
  for (const name of ["main", "master"]) {
    const ref = resolveBranch(cwd, name, remote);
    if (ref) return { name, ref, source: "default branch" };
  }
  return undefined;
}

/**
 * The current branch measured against the integration branch: commits ahead, and the
 * age in hours of the oldest of them by author time (which a rebase keeps).
 */
export function branchAge(cwd, { remote = "origin", now = Date.now() } = {}) {
  const branch = tryGit(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const integration = integrationBranch(cwd, remote);
  if (!integration) return { branch, integration: undefined, ahead: 0, ageHours: 0 };
  const times = git(cwd, ["log", "--format=%at", `${integration.ref}..HEAD`])
    .split("\n")
    .filter(Boolean)
    .map(Number);
  const oldest = times.length ? Math.min(...times) : undefined;
  const ageHours = oldest === undefined ? 0 : Math.max(0, (now - oldest * 1000) / 3_600_000);
  return { branch, integration, ahead: times.length, ageHours };
}

/**
 * The warning for a measured branch, or undefined. `hasPr` is true, false, or undefined
 * when it couldn't be checked; only a known open PR silences the warning.
 */
export function warning({ branch, integration, ahead, ageHours }, hasPr) {
  if (!branch || !integration || branch === integration.name || ahead === 0 || hasPr === true) return undefined;
  const reasons = [];
  if (ageHours > MAX_AGE_HOURS) reasons.push(`its first commit is ${Math.floor(ageHours / 24)} day(s) old`);
  if (ahead >= MAX_COMMITS) reasons.push(`it is ${ahead} commits ahead of ${integration.ref}`);
  if (reasons.length === 0) return undefined;
  const pr = hasPr === false ? "no open PR" : "no open PR found (gh could not check)";
  return `branch ${branch}: ${reasons.join(" and ")}, with ${pr}. Open a draft PR into ${integration.name} now, or split the work, so it merges small.`;
}

/** True or false from `gh`, or undefined when gh is missing, offline or not logged in. */
export function openPr(cwd, branch) {
  try {
    const out = execFileSync("gh", ["pr", "list", "--head", branch, "--state", "open", "--json", "number"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15_000,
    });
    return JSON.parse(out).length > 0;
  } catch {
    return undefined;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dir = resolve(args.find((a) => !a.startsWith("--")) ?? process.cwd());
  let root;
  let age;
  try {
    root = git(dir, ["rev-parse", "--show-toplevel"]);
    age = branchAge(root);
  } catch (e) {
    console.error(`branch-age: ${e.message.split("\n")[0]}`);
    process.exit(2);
  }
  if (!age.integration) {
    console.error("branch-age: no integration branch found (rachetari.json integration, develop, origin/HEAD, main, master)");
    process.exit(2);
  }
  const hasPr = args.includes("--no-gh") || !age.branch ? undefined : openPr(root, age.branch);
  const text = warning(age, hasPr);
  if (text) {
    console.log(`WARNING ${text}`);
    process.exit(1);
  }
  console.log(
    `branch ${age.branch ?? "(detached)"}: ${age.ahead} commit(s) ahead of ${age.integration.ref} (${age.integration.source}), ${Math.floor(age.ageHours)}h old; ok`,
  );
}
