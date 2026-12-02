#!/usr/bin/env node
// PreToolUse hook for the Bash and PowerShell tools. It denies the commands a
// session must leave to the owner: `gh pr merge`, `gh pr ready`, and any
// `git push` that lands on `main` or `staging`. Everything else passes.
//
// It reads the hook input (JSON) on stdin and, to deny, prints a PreToolUse
// decision on stdout. It fails open on input it can't parse, because the
// permission rules in settings.json still deny `gh pr merge` and `gh pr ready`.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PROTECTED = new Set(["main", "staging"]);
const SHELLS = new Set([
  "bash",
  "sh",
  "zsh",
  "pwsh",
  "powershell",
  "cmd",
  "wsl",
]);
const WRAPPERS = new Set([
  "sudo",
  "env",
  "command",
  "exec",
  "time",
  "nohup",
  "xargs",
  "&",
  "invoke-expression",
  "iex",
  "start-process",
]);
// git options that take a separate value before the subcommand.
const GIT_VALUE_OPTS = new Set(["-c", "-C", "--git-dir", "--work-tree"]);
// `git push` options that take a separate value.
const PUSH_VALUE_OPTS = new Set([
  "--repo",
  "-o",
  "--push-option",
  "--receive-pack",
  "--exec",
  "--signed",
]);

/** Lower-cased program name without path or `.exe`. */
const program = (word) =>
  word
    .replace(/^.*[\\/]/, "")
    .replace(/\.exe$/i, "")
    .toLowerCase();

/**
 * Splits a command line into simple commands, each a list of words. Quotes are
 * dropped rather than honoured, so `bash -c "git push origin main"` is still
 * read as a push. That can over-match an echoed string, which is the safe way
 * to be wrong here.
 */
export function simpleCommands(line) {
  return line
    .replace(/["'`]/g, " ")
    .split(/&&|\|\||[;|\n\r(){}]|\$\(|&(?!\S)/)
    .map((part) => part.trim().split(/\s+/).filter(Boolean))
    .filter((words) => words.length > 0);
}

/** Drops leading env assignments, wrappers and `<shell> -c`, recursively. */
function unwrap(words) {
  let rest = words;
  for (;;) {
    while (rest.length && /^\w+=/.test(rest[0])) rest = rest.slice(1);
    if (!rest.length) return rest;
    const head = program(rest[0]);
    if (WRAPPERS.has(head)) {
      rest = rest.slice(1);
      continue;
    }
    if (SHELLS.has(head)) {
      const at = rest.findIndex((w, i) => i > 0 && !w.startsWith("-"));
      const flag = rest.findIndex(
        (w, i) => i > 0 && /^(-c|-command|\/c|-encodedcommand)$/i.test(w),
      );
      if (flag > 0) rest = rest.slice(flag + 1);
      else if (at > 0) rest = rest.slice(at);
      else return [];
      continue;
    }
    return rest;
  }
}

function currentBranch(dir) {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }).trim();
  } catch {
    return "";
  }
}

/** Branch name a refspec writes to; `HEAD` means the branch checked out in `dir`. */
function destination(refspec, dir) {
  const spec = refspec.replace(/^\+/, "");
  const dst = spec.includes(":") ? spec.slice(spec.indexOf(":") + 1) : spec;
  const name = dst.replace(/^refs\/heads\//, "");
  return name === "HEAD" || name === "@" ? currentBranch(dir) : name;
}

/** Why a `git ...` command is denied, or "" if it is allowed. */
function checkGit(args, cwd) {
  let dir = cwd;
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C") dir = args[i + 1] ?? dir;
    i += GIT_VALUE_OPTS.has(args[i]) ? 2 : 1;
  }
  if (args[i] !== "push") return "";
  const positional = [];
  for (let j = i + 1; j < args.length; j++) {
    const arg = args[j];
    if (arg === "--all" || arg === "--mirror" || arg === "--branches") {
      return `git push ${arg} would push main and staging`;
    }
    if (PUSH_VALUE_OPTS.has(arg)) j++;
    else if (!arg.startsWith("-")) positional.push(arg);
  }
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) {
    const branch = currentBranch(dir);
    return PROTECTED.has(branch)
      ? `git push with no refspec from branch ${branch}`
      : "";
  }
  const hit = refspecs.map((r) => destination(r, dir)).find((b) => PROTECTED.has(b));
  return hit ? `git push to ${hit}` : "";
}

/** Why a command line is denied, or "" if it is allowed. */
export function verdict(line, cwd = process.cwd()) {
  for (const words of simpleCommands(line)) {
    const [head, ...args] = unwrap(words);
    if (!head) continue;
    const name = program(head);
    if (name === "gh" && args[0] === "pr") {
      if (args[1] === "merge") return "gh pr merge";
      if (args[1] === "ready") return "gh pr ready";
    }
    if (name === "git") {
      const why = checkGit(args, cwd);
      if (why) return why;
    }
  }
  return "";
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return;
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") return;
  const why = verdict(command, input.cwd || process.cwd());
  if (!why) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `guard-commands hook: ${why} is the owner's step. Open a ready PR into develop and leave merging, marking ready and pushes to main or staging to the owner.`,
      },
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
