import type { Gate } from "../pipeline/types.js";
import type { GitRunner } from "../preflight/types.js";

/**
 * Resume re-push (refit 4.9, owner decision 2026-12-08): a crash between the local
 * `merge --no-ff` into the integration branch and the push leaves a merge no remote has.
 * On resume the runner may push it, but ONLY the integration branch (rachetari.json
 * `integration`, default `develop`), ONLY as a fast-forward of its remote branch, with a
 * plain `git push origin <branch>` (never --force). The git runner supplies the timeout
 * and GIT_TERMINAL_PROMPT=0 (preflight/git.ts). Anything else is a hold: nothing is
 * pushed and the run reports it.
 */
export const REPUSH_BRANCH = "develop";

export type RepushStatus =
  /** The merge was local only; it is now on origin/develop. */
  | "pushed"
  /** origin/develop already has the merge: nothing to do. */
  | "already-pushed"
  /** Not the integration branch: refused with no git call. */
  | "refused"
  /** Local or remote state does not allow a safe push: nothing pushed, hold. */
  | "held";

export interface RepushResult {
  status: RepushStatus;
  detail: string;
}

export interface RepushInput {
  repoPath: string;
  /** The branch the card was merged into. Anything but the integration branch is refused. */
  base: string;
  /** The `merge --no-ff` commit to be on the remote integration branch. */
  mergeSha: string;
  remote?: string;
  /** rachetari.json `integration`; default `develop`. */
  integration?: string;
}

/** Release branches: an AI-approved card never merges into these unread (SCOPE.md). */
const RELEASE_BRANCHES = new Set(["main", "master", "staging"]);

/**
 * True when the runner may merge into and push this branch at all: exactly the
 * integration branch (default `develop`), and never a release branch. A trunk repo
 * (`integration: "main"`) gets every card as a PR the owner merges.
 */
export const mayRepush = (
  branch: string,
  integration: string = REPUSH_BRANCH,
): boolean =>
  branch !== "" && branch === integration && !RELEASE_BRANCHES.has(branch);

/**
 * Whether a card ends as a pull request the owner reads: it needs them, every card does
 * (`deliver: "pr"`), or the runner may not merge into this base.
 */
export const opensPr = (
  config: { deliver?: "merge" | "pr"; integration?: string },
  base: string,
  gate: Gate,
): boolean =>
  gate === "needs-you" ||
  config.deliver === "pr" ||
  !mayRepush(base, config.integration);

export async function repushDevelop(
  git: GitRunner,
  input: RepushInput,
): Promise<RepushResult> {
  const { repoPath, base, mergeSha } = input;
  const remote = input.remote ?? "origin";
  const branch = input.integration ?? REPUSH_BRANCH;
  if (!mayRepush(base, branch))
    return {
      status: "refused",
      detail: `refusing to push ${base}: only ${branch} may be re-pushed`,
    };
  const held = (detail: string): RepushResult => ({ status: "held", detail });
  const remoteRef = `${remote}/${branch}`;

  const fetch = await git.run(["fetch", remote, branch], repoPath);
  if (fetch.code !== 0)
    return held(
      `fetch ${remote} ${branch} ${fetch.timedOut ? "timed out" : "failed"}: ${fetch.stderr.trim().slice(0, 200)}`,
    );

  const local = await git.run(
    ["merge-base", "--is-ancestor", mergeSha, branch],
    repoPath,
  );
  if (local.code !== 0)
    return held(`local ${branch} does not contain merge ${mergeSha}`);

  const onRemote = await git.run(
    ["merge-base", "--is-ancestor", mergeSha, remoteRef],
    repoPath,
  );
  if (onRemote.code === 0)
    return {
      status: "already-pushed",
      detail: `${remoteRef} already contains ${mergeSha}`,
    };

  const ff = await git.run(
    ["merge-base", "--is-ancestor", remoteRef, branch],
    repoPath,
  );
  if (ff.code !== 0)
    return held(
      `${remoteRef} has diverged from local ${branch} (not a fast-forward); nothing pushed`,
    );

  const push = await git.run(["push", remote, branch], repoPath);
  if (push.code !== 0)
    return held(
      `push ${remote} ${branch} ${push.timedOut ? "timed out" : "failed"}: ${push.stderr.trim().slice(0, 200)}`,
    );
  return {
    status: "pushed",
    detail: `pushed ${branch} to ${remote} (${mergeSha})`,
  };
}

export type DevelopSyncStatus =
  /** origin/develop is already contained in local develop (equal or local ahead). */
  | "up-to-date"
  /** Local develop was behind origin/develop and was fast-forwarded. */
  | "fast-forwarded"
  /** Fetch failed or timed out: nothing is known about the remote. */
  | "fetch-failed"
  /** origin/develop has commits local develop lacks and a fast-forward is not possible. */
  | "diverged"
  /** Not the integration branch: refused with no git call. */
  | "refused";

export interface DevelopSync {
  status: DevelopSyncStatus;
  detail: string;
}

/**
 * Fetch the integration branch (default develop) and make sure a later
 * `push origin <branch>` can only be a fast-forward (refit 4.10, owner approved
 * 2026-12-08). With `fastForward`, a local branch that is strictly behind is brought up
 * with `merge --ff-only origin/<branch>` (the checkout must have it out and be clean; the
 * caller checks that). Never pushes, never force. The names keep "develop" from before
 * the branch was configurable.
 */
export async function syncDevelop(
  git: GitRunner,
  input: {
    repoPath: string;
    base: string;
    remote?: string;
    fastForward?: boolean;
    /** rachetari.json `integration`; default `develop`. */
    integration?: string;
  },
): Promise<DevelopSync> {
  const { repoPath, base } = input;
  const remote = input.remote ?? "origin";
  const branch = input.integration ?? REPUSH_BRANCH;
  if (!mayRepush(base, branch))
    return {
      status: "refused",
      detail: `refusing to sync ${base}: only ${branch} may be pushed`,
    };
  const remoteRef = `${remote}/${branch}`;
  const fetch = await git.run(["fetch", remote, branch], repoPath);
  if (fetch.code !== 0)
    return {
      status: "fetch-failed",
      detail: `fetch ${remote} ${branch} ${fetch.timedOut ? "timed out" : "failed"}: ${fetch.stderr.trim().slice(0, 200)}`,
    };
  const contains = await git.run(
    ["merge-base", "--is-ancestor", remoteRef, branch],
    repoPath,
  );
  if (contains.code === 0)
    return {
      status: "up-to-date",
      detail: `local ${branch} contains ${remoteRef}`,
    };
  const behind = await git.run(
    ["merge-base", "--is-ancestor", branch, remoteRef],
    repoPath,
  );
  if (behind.code === 0 && input.fastForward) {
    const cur = await git.run(["rev-parse", "--abbrev-ref", "HEAD"], repoPath);
    if (cur.stdout.trim() !== branch)
      return {
        status: "diverged",
        detail: `local ${branch} is behind ${remoteRef} and the checkout is on ${cur.stdout.trim()}, so it was not fast-forwarded`,
      };
    const ff = await git.run(["merge", "--ff-only", remoteRef], repoPath);
    if (ff.code === 0)
      return {
        status: "fast-forwarded",
        detail: `fast-forwarded local ${branch} to ${remoteRef}`,
      };
    return {
      status: "diverged",
      detail: `could not fast-forward ${branch} to ${remoteRef}: ${ff.stderr.trim().slice(0, 200)}`,
    };
  }
  return {
    status: "diverged",
    detail:
      behind.code === 0
        ? `local ${branch} is behind ${remoteRef}; nothing pushed`
        : `${remoteRef} has diverged from local ${branch} (not a fast-forward); nothing pushed`,
  };
}
