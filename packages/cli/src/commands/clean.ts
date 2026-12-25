import { join } from "node:path";

import {
  applySweep,
  type GitRunner,
  type LinkFs,
  type LoopInput,
  planSweep,
  type PullRef,
  type SweepItem,
} from "@arynbht/rachetari-runner";
import { repoDir } from "../repo-dir.js";

export interface CleanEnv {
  git: GitRunner;
  fs: Partial<LinkFs> & { readText(path: string): Promise<string> };
  /** Every pull request of the repo; undefined when they can't be listed. */
  listPulls?: ((repo: string) => Promise<PullRef[] | undefined>) | undefined;
  out(text: string): void;
  err(text: string): void;
}

const KIND = { worktree: "worktree", local: "local", remote: "origin" };

function renderSweep(items: readonly SweepItem[], go: boolean): string {
  const group = (sweep: boolean) =>
    items
      .filter((i) => i.sweep === sweep && i.why !== "protected")
      .map((i) => `  ${KIND[i.kind].padEnd(8)} ${i.name}  (${i.why})`);
  const swept = group(true);
  const kept = group(false);
  return `${[
    `rachetari clean: ${go ? "removing merged work" : "dry run, nothing is deleted (add --go to delete)"}`,
    `${go ? "delete" : "would delete"} (${swept.length}):`,
    ...swept,
    `keep (${kept.length}):`,
    ...kept,
  ].join("\n")}\n`;
}

/** rachetari.json `integration`, else develop. */
async function integrationOf(env: CleanEnv, repo: string): Promise<string> {
  try {
    const text = await env.fs.readText(join(repo, "rachetari.json"));
    const { integration } = JSON.parse(text) as { integration?: string };
    return integration ?? "develop";
  } catch {
    return "develop";
  }
}

/**
 * `rachetari clean [path] [--go]`: what merged work left behind, here and on origin, and
 * what stays and why. Dry run unless `--go`. Exit: 0 done, 1 refused, 2 some steps failed.
 */
export async function runClean(
  path: string,
  flags: { go?: boolean },
  env: CleanEnv,
): Promise<number> {
  const repo = repoDir(path);
  const go = !!flags.go;
  const fetched = await env.git.run(["fetch", "--prune", "origin"], repo);
  const prs = await env.listPulls?.(repo);
  if (fetched.code !== 0 || !prs) {
    env.err(
      `rachetari clean: can't ${prs ? "fetch from origin" : "list the pull requests (needs gh, signed in)"}, so nothing can be judged safely\n`,
    );
    return 1;
  }
  const items = await planSweep(env.git, {
    repoPath: repo,
    integration: await integrationOf(env, repo),
    prs,
  });
  env.out(renderSweep(items, go));
  if (!go) return 0;
  const failed = await applySweep(env.git, items, {
    repoPath: repo,
    fs: env.fs,
  });
  for (const f of failed) env.err(`failed: ${f}\n`);
  return failed.length ? 2 : 0;
}

/**
 * A run's own sweep, before its first card: `card/*` branches merged since, which is how a
 * card delivered as a PR ends. The run's own cards are left to it. Says in one line what it
 * did, and never stops the run.
 */
export async function sweepMergedCards(
  env: CleanEnv,
  run: Pick<LoopInput, "repoPath" | "cards" | "config">,
): Promise<void> {
  const { repoPath } = run;
  const prs = await env.listPulls?.(repoPath);
  if (!prs) return;
  const mine = new Set(run.cards.map((c) => `card/${c.cardId}`));
  const items = await planSweep(env.git, {
    repoPath,
    integration: run.config.integration ?? "develop",
    prs,
    only: (b) => b.startsWith("card/") && !mine.has(b),
  });
  const swept = items.filter((i) => i.sweep);
  if (swept.length === 0) return;
  const failed = await applySweep(env.git, items, { repoPath, fs: env.fs });
  const names = [...new Set(swept.map((i) => i.name))].join(", ");
  env.err(
    `· cleaned up merged cards: ${names}${failed.length ? `; failed: ${failed.join("; ")}` : ""}\n`,
  );
}
