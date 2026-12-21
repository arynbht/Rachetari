#!/usr/bin/env node
// Sets up a repo's long-lived branches for /setup (refit plan section 3, work
// package 3.2): creates `develop` and `staging` from the default branch when they
// are missing, and applies the kit's two rulesets through `gh api` where GitHub
// enforces them. Where it can't, it says why and prints a failing checklist line
// that names the gap. It never changes, moves or deletes a branch or ruleset that
// is already there. Described in branches.md beside this file.
// Usage: node branches.mjs [<repo dir>] [--dry-run]
// Exit: 0 all in place; 1 in place except what the checklist line names;
//       2 stopped (not a git repo, or git refused).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { currentDefaults } from "./rachetari-defaults.mjs";

const SECTION = "hygiene";
const ID = "repo.branch-protection";

/** Runs a command without a shell; never throws. */
export function exec(cmd, args, { cwd, input } = {}) {
  const r = spawnSync(cmd, args, {
    cwd,
    input,
    encoding: "utf8",
    windowsHide: true,
    timeout: 60_000,
  });
  return {
    ok: r.status === 0,
    out: (r.stdout ?? "").trim(),
    err: (r.stderr ?? "").trim() || r.error?.message || "",
  };
}

const firstLine = (text) => text.split(/\r?\n/).find((l) => l.trim()) ?? "";

/** Whether rachetari.json asks for a `staging` branch (the kit default when unset). */
export function wantsStaging(dir) {
  const fallback = currentDefaults().branches.staging;
  try {
    const value = JSON.parse(readFileSync(join(dir, "rachetari.json"), "utf8"))
      ?.branches?.staging;
    return typeof value === "boolean" ? value : fallback;
  } catch {
    return fallback;
  }
}

/** `owner/name` from a GitHub remote URL, or undefined for any other host. */
export function githubRepo(url) {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(url);
  return m ? `${m[1]}/${m[2]}` : undefined;
}

/** The kit's rulesets for a repo whose production branch is `main`. */
export function rulesets(main, staging) {
  const ref = (b) => `refs/heads/${b}`;
  const release = [main, ...(staging ? ["staging"] : [])];
  return [
    {
      name: "rachetari: no deletion or force-push",
      target: "branch",
      enforcement: "active",
      conditions: {
        ref_name: { include: [...release, "develop"].map(ref), exclude: [] },
      },
      rules: [{ type: "deletion" }, { type: "non_fast_forward" }],
    },
    {
      name: "rachetari: PR and green ci",
      target: "branch",
      enforcement: "active",
      conditions: { ref_name: { include: release.map(ref), exclude: [] } },
      rules: [
        {
          type: "pull_request",
          parameters: {
            required_approving_review_count: 0,
            dismiss_stale_reviews_on_push: false,
            require_code_owner_review: false,
            require_last_push_approval: false,
            required_review_thread_resolution: false,
          },
        },
        {
          type: "required_status_checks",
          parameters: {
            strict_required_status_checks_policy: false,
            required_status_checks: [{ context: "ci" }],
          },
        },
      ],
    },
  ];
}

/** Creates the missing branches, on origin when there is one, else locally. */
function ensureBranches(dir, wanted, { dryRun, run }) {
  const git = (...args) => run("git", args, { cwd: dir });
  const lines = [];
  const remote = git("remote", "get-url", "origin");
  if (!remote.ok) {
    const main = ["main", "master"].find((b) =>
      git("rev-parse", "--verify", "--quiet", `refs/heads/${b}`).ok,
    );
    if (!main) return { main: undefined, lines: ["no remote and no main branch yet: create the branches after the first commit"] };
    for (const b of wanted) {
      if (git("rev-parse", "--verify", "--quiet", `refs/heads/${b}`).ok) lines.push(`${b}: already there`);
      else if (dryRun) lines.push(`${b}: would be created from ${main} (local only: no remote)`);
      else {
        const r = git("branch", b, main);
        if (!r.ok) return { stop: `git branch ${b} failed: ${firstLine(r.err)}` };
        lines.push(`${b}: created from ${main} (local only: no remote)`);
      }
    }
    return { main, url: undefined, lines };
  }

  const heads = git("ls-remote", "--symref", "origin");
  if (!heads.ok) return { stop: `can't read origin: ${firstLine(heads.err)}` };
  const there = new Map();
  for (const [, sha, branch] of heads.out.matchAll(/^([0-9a-f]{40})\s+refs\/heads\/(\S+)$/gm))
    there.set(branch, sha);
  // The production branch: main or master, else origin's default branch, unless
  // that is one of the kit's own (an owner may make develop the default).
  const head = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(heads.out)?.[1];
  const main = ["main", "master", head].find(
    (b) => b && there.has(b) && !wanted.includes(b) && b !== "staging",
  );
  if (!main) return { main: undefined, url: remote.out, lines: ["origin has no main branch yet: push the first commit to main, then run /setup again"] };
  const base = there.get(main);
  const missing = wanted.filter((b) => !there.has(b));
  for (const b of wanted.filter((w) => there.has(w))) lines.push(`${b}: already on origin`);
  if (missing.length && !dryRun) {
    const fetched = git("fetch", "--quiet", "origin", `refs/heads/${main}`);
    if (!fetched.ok) return { stop: `git fetch origin ${main} failed: ${firstLine(fetched.err)}` };
  }
  for (const b of missing) {
    if (dryRun) {
      lines.push(`${b}: would be created on origin from ${main} (${base.slice(0, 7)})`);
      continue;
    }
    const pushed = git("push", "--quiet", "origin", `${base}:refs/heads/${b}`);
    if (!pushed.ok) return { stop: `creating ${b} on origin failed: ${firstLine(pushed.err)}` };
    lines.push(`${b}: created on origin from ${main} (${base.slice(0, 7)})`);
  }
  return { main, url: remote.out, lines };
}

/** Why GitHub wouldn't enforce rulesets here, or undefined when it should. */
function notEnforced(repo, gh) {
  const info = gh("api", `repos/${repo}`);
  if (!info.ok) return `gh can't read ${repo} (${firstLine(info.err)})`;
  const { private: isPrivate, owner } = JSON.parse(info.out);
  if (!isPrivate) return undefined;
  const who = owner.type === "Organization" ? gh("api", `orgs/${owner.login}`) : gh("api", "user");
  const account = who.ok ? JSON.parse(who.out) : {};
  const plan = owner.type === "Organization" || account.login === owner.login ? account.plan?.name : undefined;
  return plan === "free" ? "a private repo on GitHub Free: rulesets are not enforced there" : undefined;
}

/** Applies each kit ruleset that isn't on the repo yet, by name. */
function ensureRulesets(repo, main, staging, { dryRun, gh }) {
  const lines = [];
  const why = notEnforced(repo, gh);
  if (why) return { gap: why, lines };
  const list = gh("api", `repos/${repo}/rulesets`, "--paginate");
  if (!list.ok) return { gap: `can't list ${repo}'s rulesets (${firstLine(list.err)})`, lines };
  const names = new Set(JSON.parse(list.out || "[]").map((r) => r.name));
  for (const ruleset of rulesets(main, staging)) {
    if (names.has(ruleset.name)) lines.push(`ruleset "${ruleset.name}": already there, left as it is`);
    else if (dryRun) lines.push(`ruleset "${ruleset.name}": would be applied`);
    else {
      const made = gh("api", "--method", "POST", `repos/${repo}/rulesets`, "--input", "-", { input: JSON.stringify(ruleset) });
      if (!made.ok) return { gap: `GitHub refused ruleset "${ruleset.name}" (${firstLine(made.err || made.out)})`, lines };
      lines.push(`ruleset "${ruleset.name}": applied`);
    }
  }
  return { gap: undefined, lines };
}

/** The CHECKLIST.md line for this repo's branch protection. */
function checklistLine(main, staging, repo, gap, dryRun) {
  const release = [main ?? "main", ...(staging ? ["staging"] : [])];
  const what = `\`${ID}\` ${[...release, "develop"].join(", ")} can't be deleted or force-pushed; ${release.join(" and ")} take changes only by a PR with a green \`ci\``;
  const check = repo ? `gh api repos/${repo}/rulesets` : "node branches.mjs (/setup)";
  if (gap) return `- [ ] ${what} · stage: foundation · check: ${check} (not enforced: ${gap}. Until it is, GitHub won't stop a deletion, a force-push or a direct push to these branches)`;
  if (dryRun) return `- [ ] unchecked: ${what} · stage: foundation · check: ${check} (dry run: nothing applied yet)`;
  return `- [x] ${what} · stage: foundation · check: ${check}`;
}

/** Creates the branches and applies the rulesets for the repo at `dir`. */
export function run(dir, { dryRun = false, run: runner = exec } = {}) {
  if (!runner("git", ["rev-parse", "--git-dir"], { cwd: dir }).ok)
    return { status: "error", lines: [`${dir} is not a git repo: nothing done`] };
  const staging = wantsStaging(dir);
  const wanted = ["develop", ...(staging ? ["staging"] : [])];
  const branches = ensureBranches(dir, wanted, { dryRun, run: runner });
  if (branches.stop) return { status: "error", lines: [branches.stop] };

  const repo = branches.url && githubRepo(branches.url);
  const gh = (...args) => {
    const opts = typeof args.at(-1) === "object" ? args.pop() : {};
    return runner("gh", args, { cwd: dir, ...opts });
  };
  let gap;
  let ruleLines = [];
  if (!branches.url) gap = "no remote, so no rulesets";
  else if (!repo) gap = "origin isn't on GitHub, so no rulesets";
  else if (!branches.main) gap = "origin has no default branch yet";
  else ({ gap, lines: ruleLines } = ensureRulesets(repo, branches.main, staging, { dryRun, gh }));

  const lines = [
    ...branches.lines,
    ...(staging ? [] : ["staging: not used (rachetari.json branches.staging is false)"]),
    ...ruleLines,
    ...(gap ? [`rulesets not in place: ${gap}`] : []),
    `checklist (${SECTION}): ${checklistLine(branches.main, staging, repo, gap, dryRun)}`,
  ];
  return { status: gap ? "gap" : "ok", lines };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dir = resolve(args.find((a) => !a.startsWith("--")) ?? ".");
  const result = existsSync(dir)
    ? run(dir, { dryRun: args.includes("--dry-run") })
    : { status: "error", lines: [`${dir} doesn't exist`] };
  for (const line of result.lines) console.log(line);
  process.exitCode = { ok: 0, gap: 1, error: 2 }[result.status];
}
