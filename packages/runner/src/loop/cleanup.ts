import type { GitRunner } from "../preflight/types.js";
import { unlinkDependencies, type LinkFs } from "../pipeline/link-deps.js";
import { attachedWorktree, worktreePath } from "../pipeline/worktree.js";

// Same rules as scripts/gc.mjs: the NEVER set, the `refit/` protection, the
// `merge-base --is-ancestor` merge test, the worktree-list parsing, and the
// remove -> prune -> branch -d -> remote delete order. Keep the two in step.
const NEVER = new Set(["main", "staging", "develop", "HEAD"]);

/** Hard refusal: these branches are never removed or deleted by the runner. */
export function isProtectedBranch(branch: string): boolean {
  const name = branch.replace(/^refs\/heads\//, "").replace(/^origin\//, "");
  return NEVER.has(name) || name.startsWith("refit/");
}

export type CleanupStatus =
  "cleaned" | "paused" | "refused" | "not-merged" | "failed";

export interface CleanupResult {
  status: CleanupStatus;
  /** Steps that ran, in order. */
  steps: string[];
  detail: string;
}

export interface CleanupInput {
  repoPath: string;
  cardId: string;
  base: string;
  remote?: string;
  /** Override the default `card/<cardId>`. */
  branch?: string;
}

const norm = (p: string): string => p.split("\\").join("/").replace(/\/+$/, "");

async function registeredWorktrees(
  git: GitRunner,
  repoPath: string,
): Promise<string[]> {
  const r = await git.run(["worktree", "list", "--porcelain"], repoPath);
  return r.stdout
    .split(/\r?\n/)
    .filter((l) => l.startsWith("worktree "))
    .map((l) => norm(l.slice("worktree ".length)).toLowerCase());
}

/**
 * Cleanup after a merge: verify the merge, remove the worktree and prune,
 * delete the local branch with `-d`, then the remote branch. Pauses (changes nothing)
 * on uncommitted or unpushed work. Safe to run again after a crash: missing pieces skip.
 */
export async function cleanupMerged(
  git: GitRunner,
  input: CleanupInput,
  fs?: Partial<LinkFs>,
): Promise<CleanupResult> {
  const { repoPath, base } = input;
  const remote = input.remote ?? "origin";
  const branch = input.branch ?? `card/${input.cardId}`;
  const steps: string[] = [];
  const done = (status: CleanupStatus, detail: string): CleanupResult => ({
    status,
    steps,
    detail,
  });
  if (isProtectedBranch(branch))
    return done("refused", `refusing to clean protected branch ${branch}`);

  let wt: string;
  try {
    wt = worktreePath(repoPath, input.cardId);
  } catch (e) {
    return done("failed", (e as Error).message);
  }
  const hasWorktree = (await registeredWorktrees(git, repoPath)).includes(
    norm(wt).toLowerCase(),
  );
  const tip = await git.run(
    ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
    repoPath,
  );
  const hasBranch = tip.code === 0;

  if (hasBranch) {
    const anc = await git.run(
      ["merge-base", "--is-ancestor", tip.stdout.trim(), base],
      repoPath,
    );
    steps.push("verify-merge");
    if (anc.code !== 0)
      return done("not-merged", `${branch} is not an ancestor of ${base}`);
    const unpushed = await git.run(
      ["rev-list", "--count", branch, "--not", `--remotes=${remote}`],
      repoPath,
    );
    if (unpushed.code !== 0 || unpushed.stdout.trim() !== "0")
      return done(
        "paused",
        `unpushed work: ${unpushed.stdout.trim() || "unknown"} commit(s) on ${branch} are on no ${remote} branch`,
      );
  }
  if (hasWorktree) {
    const st = await git.run(["status", "--porcelain"], wt);
    if (st.code !== 0 || st.stdout.trim() !== "")
      return done("paused", `uncommitted changes in ${wt}`);
  }

  if (hasWorktree) {
    // Drop the dependency link first so nothing can follow it into the main checkout.
    await unlinkDependencies(fs, wt);
    const rm = await git.run(["worktree", "remove", wt], repoPath);
    steps.push("worktree-remove");
    if (rm.code !== 0)
      return done("failed", `worktree remove: ${rm.stderr.trim()}`);
  }
  await git.run(["worktree", "prune"], repoPath);
  steps.push("worktree-prune");

  if (hasBranch) {
    const d = await git.run(["branch", "-d", branch], repoPath);
    steps.push("branch-delete");
    if (d.code !== 0) return done("failed", `branch -d: ${d.stderr.trim()}`);
  }
  const rd = await git.run(["push", remote, "--delete", branch], repoPath);
  steps.push("remote-delete");
  if (rd.code !== 0 && !/remote ref does not exist/i.test(rd.stderr))
    return done("failed", `remote delete: ${rd.stderr.trim().slice(0, 200)}`);
  return done("cleaned", `${branch} merged into ${base} and removed`);
}

export type CardBranchState =
  | { state: "missing" }
  | { state: "merged"; sha: string }
  | { state: "unmerged" };

/** Did the runner's own `merge --no-ff` for this card land on `base`? */
export async function inspectCardBranch(
  git: GitRunner,
  repoPath: string,
  cardId: string,
  base: string,
): Promise<CardBranchState> {
  const merge = await git.run(
    [
      "log",
      "--first-parent",
      "--merges",
      "-n",
      "1",
      "--format=%H",
      `--grep=^Merge branch 'card/${cardId}'`,
      base,
    ],
    repoPath,
  );
  if (merge.code === 0 && merge.stdout.trim() !== "")
    return { state: "merged", sha: merge.stdout.trim() };
  const tip = await git.run(
    ["rev-parse", "--verify", "--quiet", `refs/heads/card/${cardId}`],
    repoPath,
  );
  return tip.code === 0 ? { state: "unmerged" } : { state: "missing" };
}

/**
 * Drops a crashed run's unmerged card work so a fresh builder can start: force-removes
 * the worktree and deletes `card/<id>` (never a protected branch).
 */
export async function discardCardWork(
  git: GitRunner,
  repoPath: string,
  cardId: string,
  fs?: Partial<LinkFs>,
): Promise<void> {
  const branch = `card/${cardId}`;
  if (isProtectedBranch(branch)) return;
  const wt = worktreePath(repoPath, cardId);
  // Links first, registered or not: git can forget a worktree and leave its folder behind
  // with only our links in it, and `worktree add` takes an existing folder only when empty.
  await unlinkDependencies(fs, wt);
  if (
    (await registeredWorktrees(git, repoPath)).includes(norm(wt).toLowerCase())
  )
    await git.run(["worktree", "remove", "--force", wt], repoPath);
  await git.run(["worktree", "prune"], repoPath);
  await git.run(["branch", "-D", branch], repoPath);
}

/**
 * Commits what is uncommitted in the card's worktree to its branch; false when git would
 * not. Without the repo's commit hooks: they judge finished work.
 */
async function commitUnfinished(
  deps: { git: GitRunner; fs?: Partial<LinkFs> },
  repoPath: string,
  cardId: string,
): Promise<boolean> {
  const wt = await attachedWorktree(deps.git, repoPath, cardId);
  if (!wt) return true;
  await unlinkDependencies(deps.fs, wt.path);
  const st = await deps.git.run(["status", "--porcelain"], wt.path);
  if (st.code !== 0) return false;
  if (st.stdout.trim() === "") return true;
  const msg = `card ${cardId}: unfinished work, kept before a rebuild`;
  for (const args of [
    ["add", "-A"],
    ["commit", "--no-verify", "-m", msg],
  ])
    if ((await deps.git.run(args, wt.path)).code !== 0) return false;
  return true;
}

/**
 * A card branch an earlier run left behind (a held card, trial F15): kept under the tag
 * `rachetari/held/<card>/<run>`, with what was uncommitted in its worktree (a builder the
 * budget stopped), so its work and its question survive, then the branch and worktree are
 * dropped so the card can be built again. Returns the tag, or undefined when there was
 * nothing to keep or it could not be kept (then nothing is dropped).
 */
export async function keepLeftBranch(
  deps: { git: GitRunner; fs?: Partial<LinkFs> },
  at: { repoPath: string; cardId: string; base: string; runId: string },
): Promise<string | undefined> {
  const b = await inspectCardBranch(deps.git, at.repoPath, at.cardId, at.base);
  if (b.state !== "unmerged") return undefined;
  if (!(await commitUnfinished(deps, at.repoPath, at.cardId))) return undefined;
  const tag = `rachetari/held/${at.cardId}/${at.runId}`;
  const t = await deps.git.run(
    ["tag", "-f", tag, `refs/heads/card/${at.cardId}`],
    at.repoPath,
  );
  if (t.code !== 0) return undefined;
  await discardCardWork(deps.git, at.repoPath, at.cardId, deps.fs);
  return tag;
}

/** `keepLeftBranch` for a card in the run, noting what it kept in the card's recovery list. */
export async function keepLeftBranchOf(
  deps: { git: GitRunner; fs?: Partial<LinkFs> },
  cs: { card: { cardId: string }; recovered?: string[] },
  at: { repoPath: string; base: string; runId: string },
): Promise<string | undefined> {
  const { cardId } = cs.card;
  const tag = await keepLeftBranch(deps, { ...at, cardId });
  if (tag)
    cs.recovered = [
      ...(cs.recovered ?? []),
      `an earlier run's card/${cardId} was kept as tag ${tag}, then rebuilt`,
    ];
  return tag;
}
