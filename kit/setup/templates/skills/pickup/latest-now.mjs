#!/usr/bin/env node
// Which branch holds the newest NOW.md (the resume point of a session without a card).
// Reads `git for-each-ref` and `git log`; fetches nothing and writes nothing.
// Usage: node latest-now.mjs [<repo dir>] [--remote <name>]   (default remote: origin)
// Prints one line per branch whose NOW.md changed, newest first:
//   <ISO date>  <branch>  <short sha>  <commit subject>
// Exit: 0 found at least one; 1 no branch has a NOW.md; 2 not a git repo.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const git = (cwd, args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/** Branch names under refs/remotes/<remote>/, without HEAD. */
export function remoteBranches(cwd, remote = "origin") {
  return git(cwd, ["for-each-ref", "--format=%(refname:short)", `refs/remotes/${remote}/`])
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && l !== `${remote}/HEAD` && l !== remote);
}

/**
 * The last commit on `ref` that touched NOW.md, or undefined. Dated by author time, which
 * a rebase keeps, so a rebased old branch doesn't look like the newest resume point.
 */
export function lastNowCommit(cwd, ref) {
  const out = git(cwd, ["log", "-1", "--format=%at%x09%aI%x09%h%x09%s", ref, "--", "NOW.md"]).trim();
  if (!out) return undefined;
  const [at = "0", date = "", sha = "", ...subject] = out.split("\t");
  return { ref, at: Number(at), date, sha, subject: subject.join("\t") };
}

/** Every branch's last NOW.md commit, newest first. */
export function latestNow(cwd, remote = "origin") {
  return remoteBranches(cwd, remote)
    .map((ref) => lastNowCommit(cwd, ref))
    .filter((x) => x !== undefined)
    .sort((a, b) => b.at - a.at);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--remote");
  const remote = at >= 0 ? (args[at + 1] ?? "origin") : "origin";
  const dir = resolve(args.find((a, i) => !a.startsWith("--") && i !== at + 1) ?? process.cwd());
  let rows;
  try {
    rows = latestNow(dir, remote);
  } catch (e) {
    console.error(`latest-now: ${e.message.split("\n")[0]}`);
    process.exit(2);
  }
  if (rows.length === 0) {
    console.log(`no branch on ${remote} has a NOW.md (run git fetch first?)`);
    process.exit(1);
  }
  for (const r of rows) console.log(`${r.date}  ${r.ref}  ${r.sha}  ${r.subject}`);
}
