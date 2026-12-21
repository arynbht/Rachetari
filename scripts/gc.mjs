// Sweep merged branches and stale worktrees. A dry run by default: it prints
// the plan and changes nothing until it's run again with --delete.
//
//   node scripts/gc.mjs [--dry-run]          list what would go
//   node scripts/gc.mjs --delete             delete exactly that list
//
// Options:
//   --also <branch>   also sweep this branch (repeatable), but only when its
//                     tip is already on <remote>/main
//   --remote <name>   the remote to read and delete on (default: origin)
//   --no-fetch        skip `git fetch --prune` first
//
// What it sweeps:
//   - `card/*` branches, on the remote and local, whose tip is merged: an
//     ancestor of <remote>/develop, /staging or /main, or the head of a merged
//     pull request (squash merges).
//   - each --also branch whose tip is on <remote>/main.
//   - worktrees whose branch is swept (or whose detached HEAD is merged), and
//     entries git reports as prunable.
//
// What it never touches: main, staging, develop, any refit/* branch, the head
// or base branch of any open pull request, the main worktree, a locked worktree, and a
// worktree with uncommitted changes (it pauses and lists those instead). With
// --delete it refuses to run when it can't list open pull requests (needs gh).
// Remote deletes are leased to the tip it checked, so a branch that moved since
// is left alone.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

const NEVER = new Set(["main", "staging", "develop", "HEAD"]);
const BASES = ["develop", "staging", "main"];
const PUSH_BATCH = 25;

const ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
};

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    env: ENV,
    windowsHide: true,
    timeout: 120_000,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  }).trim();
}

const git = (...args) => run("git", args);

function gitOk(...args) {
  try {
    run("git", args);
    return true;
  } catch {
    return false;
  }
}

const lines = (text) => (text ? text.split(/\r?\n/) : []);

function parseCli() {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      delete: { type: "boolean", default: false },
      also: { type: "string", multiple: true, default: [] },
      remote: { type: "string", default: "origin" },
      "no-fetch": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  if (values.help) {
    console.log(
      "usage: node scripts/gc.mjs [--dry-run | --delete] [--also <branch>]... [--remote <name>] [--no-fetch]",
    );
    process.exit(0);
  }
  if (values.delete && values["dry-run"]) {
    console.error("gc: --dry-run and --delete can't be used together");
    process.exit(2);
  }
  return values;
}

const isProtected = (branch) =>
  NEVER.has(branch) || branch.startsWith("refit/");

// The open and merged pull requests by head branch, from gh. null when gh
// can't answer, which a --delete run treats as fatal.
function pullRequests() {
  try {
    const json = run("gh", [
      "pr",
      "list",
      "--state",
      "all",
      "--limit",
      "1000",
      "--json",
      "headRefName,headRefOid,baseRefName,state,number",
    ]);
    const open = new Map();
    const mergedHeads = new Map();
    for (const pr of JSON.parse(json)) {
      // Deleting an open PR's base branch closes the PR, so both ends count.
      if (pr.state === "OPEN") {
        open.set(pr.headRefName, `open PR #${pr.number}`);
        if (!open.has(pr.baseRefName))
          open.set(pr.baseRefName, `base of open PR #${pr.number}`);
      }
      if (pr.state === "MERGED")
        mergedHeads.set(`${pr.headRefName}@${pr.headRefOid}`, pr.number);
    }
    return { open, mergedHeads };
  } catch (err) {
    console.error(`gc: can't list pull requests with gh: ${firstLine(err)}`);
    return null;
  }
}

function firstLine(err) {
  return String(err.stderr || err.message || err).split(/\r?\n/)[0];
}

function remoteBranches(remote) {
  const out = git(
    "for-each-ref",
    "--format=%(refname:strip=3) %(objectname)",
    `refs/remotes/${remote}/`,
  );
  return lines(out)
    .map((l) => l.split(" "))
    .filter(([name]) => name !== "HEAD")
    .map(([name, sha]) => ({ name, sha }));
}

function localBranches() {
  const out = git(
    "for-each-ref",
    "--format=%(refname:strip=2) %(objectname)",
    "refs/heads/",
  );
  return lines(out)
    .map((l) => l.split(" "))
    .map(([name, sha]) => ({ name, sha }));
}

// Where a commit is merged, or null: the first base whose history holds it,
// else a merged pull request with exactly this head.
function mergedInto(ctx, branch, sha) {
  for (const base of ctx.bases) {
    if (gitOk("merge-base", "--is-ancestor", sha, `${ctx.remote}/${base}`))
      return `on ${ctx.remote}/${base}`;
  }
  const pr = ctx.prs?.mergedHeads.get(`${branch}@${sha}`);
  return pr ? `PR #${pr} merged` : null;
}

// Decide one branch: { sweep: true, why } or { sweep: false, why } or null
// when it's not ours to judge (not card/*, not --also).
function judge(ctx, branch, sha) {
  if (isProtected(branch)) return { sweep: false, why: "protected" };
  const openPr = ctx.prs?.open.get(branch);
  if (openPr) return { sweep: false, why: openPr };
  if (ctx.also.has(branch)) {
    const onMain = gitOk(
      "merge-base",
      "--is-ancestor",
      sha,
      `${ctx.remote}/main`,
    );
    return onMain
      ? { sweep: true, why: `on ${ctx.remote}/main` }
      : { sweep: false, why: `not on ${ctx.remote}/main` };
  }
  if (!branch.startsWith("card/")) return null;
  const where = mergedInto(ctx, branch, sha);
  return where
    ? { sweep: true, why: where }
    : { sweep: false, why: "not merged" };
}

function worktrees() {
  const blocks = git("worktree", "list", "--porcelain").split(/\r?\n\r?\n/);
  return blocks
    .filter((b) => b.trim())
    .map((block) => {
      const wt = {};
      for (const line of lines(block)) {
        const [key, ...rest] = line.split(" ");
        wt[key] = rest.join(" ") || true;
      }
      return {
        path: wt.worktree,
        head: wt.HEAD,
        branch:
          typeof wt.branch === "string"
            ? wt.branch.replace(/^refs\/heads\//, "")
            : null,
        locked: Boolean(wt.locked),
        prunable: Boolean(wt.prunable),
      };
    });
}

function dirty(path) {
  try {
    return run("git", ["-C", path, "status", "--porcelain"]) !== "";
  } catch {
    return true; // can't tell: treat as dirty and leave it
  }
}

function judgeWorktree(ctx, wt, index) {
  if (index === 0) return null; // the main worktree is never ours
  if (wt.prunable) return { sweep: true, why: "prunable (folder is gone)" };
  if (wt.locked) return { sweep: false, why: "locked" };
  let verdict;
  if (wt.branch) {
    verdict = judge(ctx, wt.branch, wt.head);
    if (!verdict) return null;
  } else {
    const where = mergedInto(ctx, "", wt.head);
    verdict = where
      ? { sweep: true, why: `detached at merged commit, ${where}` }
      : { sweep: false, why: "detached, not merged" };
  }
  if (verdict.sweep && dirty(wt.path))
    return { sweep: false, why: "uncommitted changes (paused)" };
  return verdict;
}

function plan(ctx) {
  const items = [];
  const wts = worktrees();
  const removedPaths = new Set();
  wts.forEach((wt, i) => {
    const v = judgeWorktree(ctx, wt, i);
    if (!v) return;
    items.push({
      kind: "worktree",
      name: wt.path,
      sha: wt.head,
      branch: wt.branch,
      prunable: wt.prunable,
      ...v,
    });
    if (v.sweep) removedPaths.add(wt.path);
  });
  const checkedOut = new Map(
    wts
      .filter((wt) => wt.branch && !removedPaths.has(wt.path))
      .map((wt) => [wt.branch, wt.path]),
  );
  for (const { name, sha } of localBranches()) {
    let v = judge(ctx, name, sha);
    if (!v) continue;
    if (v.sweep && checkedOut.has(name))
      v = { sweep: false, why: `checked out in ${checkedOut.get(name)}` };
    items.push({ kind: "local", name, sha, ...v });
  }
  for (const { name, sha } of remoteBranches(ctx.remote)) {
    const v = judge(ctx, name, sha);
    if (v) items.push({ kind: "remote", name, sha, ...v });
  }
  return items;
}

function print(items, remote) {
  const label = { worktree: "worktree", local: "local", remote: remote };
  for (const sweep of [true, false]) {
    const group = items.filter((i) => i.sweep === sweep);
    console.log(`\n${sweep ? "DELETE" : "KEEP"} (${group.length})`);
    for (const i of group)
      console.log(
        `  ${label[i.kind].padEnd(8)} ${i.name.padEnd(28)} ${String(i.sha ?? "").slice(0, 8)}  ${i.why}`,
      );
  }
  const count = (k) => items.filter((i) => i.sweep && i.kind === k).length;
  console.log(
    `\n${count("remote")} remote branches, ${count("local")} local branches, ${count("worktree")} worktrees to delete`,
  );
}

function deleteAll(items, remote) {
  let failed = 0;
  const step = (desc, fn) => {
    try {
      const out = fn();
      console.log(`ok      ${desc}${out ? `\n${out}` : ""}`);
    } catch (err) {
      failed++;
      console.log(`FAILED  ${desc}: ${firstLine(err)}`);
    }
  };
  for (const wt of items.filter((i) => i.sweep && i.kind === "worktree")) {
    if (wt.prunable) continue;
    step(`worktree remove ${wt.name}`, () =>
      git("worktree", "remove", wt.name),
    );
  }
  step("worktree prune", () => git("worktree", "prune", "-v"));
  for (const b of items.filter((i) => i.sweep && i.kind === "local"))
    step(`branch -d ${b.name}`, () => git("branch", "-d", b.name));
  const remotes = items.filter((i) => i.sweep && i.kind === "remote");
  for (let i = 0; i < remotes.length; i += PUSH_BATCH) {
    const batch = remotes.slice(i, i + PUSH_BATCH);
    const leases = batch.map(
      (b) => `--force-with-lease=refs/heads/${b.name}:${b.sha}`,
    );
    const refs = batch.map((b) => `:refs/heads/${b.name}`);
    step(`push ${remote} --delete ${batch.map((b) => b.name).join(" ")}`, () =>
      run("git", ["push", "--porcelain", ...leases, remote, ...refs], {
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  }
  return failed;
}

function main() {
  const args = parseCli();
  const remote = args.remote;
  if (!args["no-fetch"]) git("fetch", "--prune", "--quiet", remote);
  const prs = pullRequests();
  if (!prs && args.delete) {
    console.error("gc: refusing to delete without the open pull request list");
    process.exit(1);
  }
  const bases = BASES.filter((b) =>
    gitOk("rev-parse", "--verify", "--quiet", `refs/remotes/${remote}/${b}`),
  );
  const ctx = { remote, prs, bases, also: new Set(args.also) };
  const items = plan(ctx);
  console.log(
    args.delete
      ? "gc: deleting"
      : "gc: dry run (nothing is deleted; run with --delete to act)",
  );
  if (!prs)
    console.log(
      "gc: WARNING open pull requests unknown; branches with one are not excluded",
    );
  print(items, remote);
  if (!args.delete) return;
  console.log("");
  const failed = deleteAll(items, remote);
  if (failed) {
    console.error(`gc: ${failed} step(s) failed`);
    process.exit(1);
  }
}

main();
