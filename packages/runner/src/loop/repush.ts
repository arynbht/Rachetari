import type { GitRunner } from "../preflight/types.js";

/**
 * Resume re-push (refit 4.9, owner decision 2026-12-08): a crash between the local
 * `merge --no-ff` into develop and the push leaves a merge no remote has. On resume the
 * runner may push it, but ONLY branch `develop`, ONLY as a fast-forward of origin/develop,
 * with a plain `git push origin develop` (never --force). The git runner supplies the
 * timeout and GIT_TERMINAL_PROMPT=0 (preflight/git.ts). Anything else is a hold: nothing
 * is pushed and the run reports it.
 */
export const REPUSH_BRANCH = "develop";

export type RepushStatus =
  /** The merge was local only; it is now on origin/develop. */
  | "pushed"
  /** origin/develop already has the merge: nothing to do. */
  | "already-pushed"
  /** Not develop: refused with no git call. */
  | "refused"
  /** Local or remote state does not allow a safe push: nothing pushed, hold. */
  | "held";

export interface RepushResult {
  status: RepushStatus;
  detail: string;
}

export interface RepushInput {
  repoPath: string;
  /** The branch the card was merged into. Anything but `develop` is refused. */
  base: string;
  /** The `merge --no-ff` commit to be on origin/develop. */
  mergeSha: string;
  remote?: string;
}

/** True when a push of this branch is permitted at all (exactly `develop`). */
export const mayRepush = (branch: string): boolean => branch === REPUSH_BRANCH;

export async function repushDevelop(
  git: GitRunner,
  input: RepushInput,
): Promise<RepushResult> {
  const { repoPath, base, mergeSha } = input;
  const remote = input.remote ?? "origin";
  if (!mayRepush(base))
    return {
      status: "refused",
      detail: `refusing to push ${base}: only ${REPUSH_BRANCH} may be re-pushed`,
    };
  const held = (detail: string): RepushResult => ({ status: "held", detail });
  const remoteRef = `${remote}/${REPUSH_BRANCH}`;

  const fetch = await git.run(["fetch", remote, REPUSH_BRANCH], repoPath);
  if (fetch.code !== 0)
    return held(
      `fetch ${remote} ${REPUSH_BRANCH} ${fetch.timedOut ? "timed out" : "failed"}: ${fetch.stderr.trim().slice(0, 200)}`,
    );

  const local = await git.run(
    ["merge-base", "--is-ancestor", mergeSha, REPUSH_BRANCH],
    repoPath,
  );
  if (local.code !== 0)
    return held(`local ${REPUSH_BRANCH} does not contain merge ${mergeSha}`);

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
    ["merge-base", "--is-ancestor", remoteRef, REPUSH_BRANCH],
    repoPath,
  );
  if (ff.code !== 0)
    return held(
      `${remoteRef} has diverged from local ${REPUSH_BRANCH} (not a fast-forward); nothing pushed`,
    );

  const push = await git.run(["push", remote, REPUSH_BRANCH], repoPath);
  if (push.code !== 0)
    return held(
      `push ${remote} ${REPUSH_BRANCH} ${push.timedOut ? "timed out" : "failed"}: ${push.stderr.trim().slice(0, 200)}`,
    );
  return {
    status: "pushed",
    detail: `pushed ${REPUSH_BRANCH} to ${remote} (${mergeSha})`,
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
  /** Not develop: refused with no git call. */
  | "refused";

export interface DevelopSync {
  status: DevelopSyncStatus;
  detail: string;
}

/**
 * Fetch origin/develop and make sure a later `push origin develop` can only be a
 * fast-forward (refit 4.10, owner approved 2026-12-08). Same checks as `repushDevelop`:
 * `fetch origin develop`, then `merge-base --is-ancestor origin/develop develop`.
 * With `fastForward`, a local develop that is strictly behind is brought up with
 * `merge --ff-only origin/develop` (the checkout must have develop out and be clean;
 * the caller checks that). Never pushes, never force.
 */
export async function syncDevelop(
  git: GitRunner,
  input: {
    repoPath: string;
    base: string;
    remote?: string;
    fastForward?: boolean;
  },
): Promise<DevelopSync> {
  const { repoPath, base } = input;
  const remote = input.remote ?? "origin";
  if (!mayRepush(base))
    return {
      status: "refused",
      detail: `refusing to sync ${base}: only ${REPUSH_BRANCH} may be pushed`,
    };
  const remoteRef = `${remote}/${REPUSH_BRANCH}`;
  const fetch = await git.run(["fetch", remote, REPUSH_BRANCH], repoPath);
  if (fetch.code !== 0)
    return {
      status: "fetch-failed",
      detail: `fetch ${remote} ${REPUSH_BRANCH} ${fetch.timedOut ? "timed out" : "failed"}: ${fetch.stderr.trim().slice(0, 200)}`,
    };
  const contains = await git.run(
    ["merge-base", "--is-ancestor", remoteRef, REPUSH_BRANCH],
    repoPath,
  );
  if (contains.code === 0)
    return {
      status: "up-to-date",
      detail: `local ${REPUSH_BRANCH} contains ${remoteRef}`,
    };
  const behind = await git.run(
    ["merge-base", "--is-ancestor", REPUSH_BRANCH, remoteRef],
    repoPath,
  );
  if (behind.code === 0 && input.fastForward) {
    const cur = await git.run(["rev-parse", "--abbrev-ref", "HEAD"], repoPath);
    if (cur.stdout.trim() !== REPUSH_BRANCH)
      return {
        status: "diverged",
        detail: `local ${REPUSH_BRANCH} is behind ${remoteRef} and the checkout is on ${cur.stdout.trim()}, so it was not fast-forwarded`,
      };
    const ff = await git.run(["merge", "--ff-only", remoteRef], repoPath);
    if (ff.code === 0)
      return {
        status: "fast-forwarded",
        detail: `fast-forwarded local ${REPUSH_BRANCH} to ${remoteRef}`,
      };
    return {
      status: "diverged",
      detail: `could not fast-forward ${REPUSH_BRANCH} to ${remoteRef}: ${ff.stderr.trim().slice(0, 200)}`,
    };
  }
  return {
    status: "diverged",
    detail:
      behind.code === 0
        ? `local ${REPUSH_BRANCH} is behind ${remoteRef}; nothing pushed`
        : `${remoteRef} has diverged from local ${REPUSH_BRANCH} (not a fast-forward); nothing pushed`,
  };
}
