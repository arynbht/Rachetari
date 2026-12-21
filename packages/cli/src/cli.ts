import { Command } from "commander";

import { type CheckCardFlags, runCheckCard } from "./commands/check-card.js";
import { type FastFlags, runFast } from "./commands/fast.js";
import { type ReleaseFlags, runReleaseCommand } from "./commands/release.js";
import { type ReviewFlags, runReview } from "./commands/review.js";
import { type RunFlags, runRun } from "./commands/run.js";
import { createRealRunEnv } from "./commands/run-real.js";

export function buildProgram(): Command {
  const program = new Command();

  program
    .name("rachetari")
    .description("AI review of a branch or a pull request, as advice");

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
    .option("--resume", "pick up .rachetari/run.json where it stopped")
    .option("--cards <ids>", "run only these card ids, in order (T-1,T-2)")
    .option("--max-cards <n>", "stop after this many cards")
    .option("--max-minutes <n>", "stop after this many minutes")
    .option(
      "--base <branch>",
      "the branch cards are built on (default: rachetari.json integration, else develop; any other base gets PRs only)",
    )
    .option("--json", "output JSON")
    .action(async (path: string, flags: RunFlags) => {
      process.exitCode = await runRun(path, flags, createRealRunEnv());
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
        createRealRunEnv(),
      );
    });

  return program;
}

export async function run(argv: string[]): Promise<void> {
  await buildProgram().parseAsync(argv);
}
