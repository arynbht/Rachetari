import { Command } from "commander";
import { readFile } from "node:fs/promises";

import { type CheckCardFlags, runCheckCard } from "./commands/check-card.js";
import { type FastFlags, runFast } from "./commands/fast.js";
import { hookMessage, realNotifier } from "./commands/notify.js";
import { type StatusFlags, runStatus } from "./commands/status.js";
import { runClean } from "./commands/clean.js";
import { type ReleaseFlags, runReleaseCommand } from "./commands/release.js";
import { type ReviewFlags, runReview } from "./commands/review.js";
import { type RunFlags, runRun } from "./commands/run.js";
import { createRealRunEnv } from "./commands/run-real.js";
import { runStranger, type StrangerFlags } from "./commands/stranger.js";
import { repoDir } from "./repo-dir.js";

/** The real run env, with the repo's notifier (refit 4.20). */
async function notifyingEnv(path: string) {
  const env = createRealRunEnv();
  env.notifier = await realNotifier(env, repoDir(path));
  return env;
}

function pidExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function addCleanCommand(program: Command): void {
  program
    .command("clean")
    .description(
      "List the branches and worktrees merged work left behind, here and on origin, and what stays and why (dry run unless --go)",
    )
    .argument("[path]", "path to the repo", ".")
    .option("--go", "delete the ones listed as merged")
    .action(async (path: string, flags: { go?: boolean }) => {
      process.exitCode = await runClean(path, flags, createRealRunEnv());
    });
}

const addTo = (value: string, before: string[]): string[] => [...before, value];

function addStrangerCommand(program: Command): void {
  program
    .command("stranger")
    .description(
      "Before launch: try on your own running app what a stranger would (open other people's data, fake a payment), and use it by keyboard only",
    )
    .argument("[path]", "path to the project", ".")
    .option("--init", "write stranger.json, an example to fill in")
    .option(
      "--url <address>",
      "the running app (default: url in stranger.json)",
    )
    .option(
      "--i-own-this <host>",
      "a public address or Firebase project you own and want tested; repeat it for each",
      addTo,
      [],
    )
    .option(
      "--allow-writes",
      "on a public address, also try changes, fake payments and many tries in a row",
    )
    .option("--json", "output JSON")
    .action(async (path: string, flags: StrangerFlags) => {
      process.exitCode = await runStranger(path, flags, {
        env: process.env,
        now: () => new Date(),
        out: (t) => process.stdout.write(t),
        err: (t) => process.stderr.write(t),
      });
    });
}

function addReviewCommand(program: Command): void {
  program
    .command("review")
    .description(
      "Judge tier 2: an AI review where only defects, contract breaches and unmet acceptance criteria block",
    )
    .argument("[path]", "path to the repo", ".")
    .option("--pr <number>", "review this pull request and post one review")
    .option("--dry-run", "with --pr: print the review instead of posting it")
    .option(
      "--fresh",
      "with --pr: review the head even when an earlier verdict on the same tree could carry",
    )
    .option(
      "--base <ref>",
      "local mode: the base the change targets",
      "origin/main",
    )
    .option("--head <ref>", "local mode: the change (default HEAD)")
    .option("--model <model>", "judge model")
    .option(
      "--token <token>",
      "GitHub token for --pr (else GITHUB_TOKEN or gh auth)",
    )
    .option("--json", "output JSON")
    .action(async (path: string, flags: ReviewFlags) => {
      process.exitCode = await runReview(path, flags);
    });
}

export function buildProgram(): Command {
  const program = new Command();

  program
    .name("rachetari")
    .description("Builds approved cards and shows how they stand");

  addReviewCommand(program);

  program
    .command("release")
    .description(
      "Open a develop -> staging PR with a changelog (dry run unless --open); never merges",
    )
    .argument("[path]", "path to the repo", ".")
    .option("--open", "open the PR (default: print what would be opened)")
    .option(
      "--tag",
      "print the next vYYYY.MM.DD tag and the commands to run after staging -> main; creates nothing",
    )
    .action(async (path: string, flags: ReleaseFlags) => {
      process.exitCode = await runReleaseCommand(path, flags);
    });

  program
    .command("check-card")
    .description(
      "Validate a card file (or stdin with -); exit 1 when it has errors",
    )
    .argument("<path>", "path to the card, or - for stdin")
    .option("--json", "output JSON")
    .action((path: string, flags: CheckCardFlags) => {
      process.exitCode = runCheckCard(path, flags);
    });

  program
    .command("run")
    .description(
      "Run approved cards unattended (dry run unless --go). Cards are read from cards/<id>.md on develop (Status: ready); --cards picks ids",
    )
    .argument("[path]", "path to the repo", ".")
    .option("--go", "actually run (default: print the plan)")
    .option(
      "--resume",
      "pick up .rachetari/run.json where it stopped, with the cards whose questions you answered in .rachetari/questions.md",
    )
    .option("--cards <ids>", "run only these card ids, in order (T-1,T-2)")
    .option("--max-cards <n>", "stop after this many cards")
    .option("--max-minutes <n>", "stop after this many minutes")
    .option("--lanes <n>", "cards at once, at most 3 (a resume keeps its own)")
    .option(
      "--base <branch>",
      "the branch cards are built on (default: rachetari.json integration, else develop; any other base gets PRs only)",
    )
    .option("--json", "output JSON")
    .action(async (path: string, flags: RunFlags) => {
      process.exitCode = await runRun(path, flags, await notifyingEnv(path));
    });

  program
    .command("fast")
    .description(
      "The fast lane: one small change from a one-line request (dry run unless --go). Past 50 lines or 2 files it becomes a PR for you",
    )
    .argument("<request>", 'what to change, e.g. "fix the typo in the footer"')
    .argument("[path]", "path to the repo", ".")
    .option("--files <paths>", "the files it may touch (a,b); default any")
    .option("--go", "actually run (default: print the plan)")
    .option("--json", "output JSON")
    .action(async (request: string, path: string, flags: FastFlags) => {
      process.exitCode = await runFast(
        path,
        request,
        flags,
        await notifyingEnv(path),
      );
    });

  program
    .command("status")
    .description(
      "One line per card of the current or last run: where it is, its PR, cost and last event",
    )
    .argument("[path]", "path to the repo", ".")
    .option("--watch", "redraw on change until the run ends")
    .option("--json", "output the run state as JSON")
    .action(async (path: string, flags: StatusFlags) => {
      process.exitCode = await runStatus(path, flags, {
        readText: (p) => readFile(p, "utf8").catch(() => undefined),
        out: (t) => process.stdout.write(t),
        wait: (ms) => new Promise((r) => setTimeout(r, ms)),
        now: () => Date.now(),
        alive: pidExists,
      });
    });

  addCleanCommand(program);
  addStrangerCommand(program);

  program
    .command("notify")
    .description(
      "Show a desktop notification (for a Claude Code Notification hook: reads its JSON on stdin)",
    )
    .argument("[message]", "the text; default the hook's message on stdin")
    .action(async (message: string | undefined) => {
      const env = createRealRunEnv();
      const stdin = message ? "" : await readStdin();
      const n = await realNotifier(env, repoDir("."));
      n.notify(hookMessage(message, stdin));
      await n.flush();
    });

  return program;
}

export async function run(argv: string[]): Promise<void> {
  await buildProgram().parseAsync(argv);
}
