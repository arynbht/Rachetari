import { mayRepush, REPUSH_BRANCH, syncDevelop } from "../loop/repush.js";
import { userChanges } from "../preflight/checks.js";
import { held } from "./hold-class.js";
import type { Outcome, PipelineDeps } from "./types.js";
import { assertNotProtected } from "./worktree.js";

/**
 * The low-card merge: a local `merge --no-ff` into the integration branch (default
 * develop), then a push. This is not `gh pr merge`. It refuses any other base, main and
 * staging unless one is the integration branch, and needs the base checked out and clean.
 */
export async function mergeLow(
  deps: PipelineDeps,
  repoPath: string,
  branch: string,
  base: string,
  integration: string = REPUSH_BRANCH,
): Promise<Outcome> {
  if (!mayRepush(base, integration))
    return held(
      "preflight",
      `refusing to merge into ${base}: only the integration branch ${integration} is merged locally`,
    );
  try {
    assertNotProtected(base, integration);
  } catch (e) {
    return held("preflight", (e as Error).message);
  }
  const cur = await deps.git.run(
    ["rev-parse", "--abbrev-ref", "HEAD"],
    repoPath,
  );
  if (cur.stdout.trim() !== base)
    return held(
      "develop-not-checked-out",
      `main checkout is on ${cur.stdout.trim()}`,
    );
  const dirty = await deps.git.run(["status", "--porcelain"], repoPath);
  const changed = userChanges(dirty.stdout);
  if (changed.length > 0)
    return held(
      "develop-not-checked-out",
      `main checkout has uncommitted changes, first: ${changed[0]}`,
    );
  const sync = await syncDevelop(deps.git, {
    repoPath,
    base,
    fastForward: true,
    integration,
  });
  if (sync.status !== "up-to-date" && sync.status !== "fast-forwarded")
    return held("push-failed", `not pushing ${base}: ${sync.detail}`);
  if (sync.status === "fast-forwarded") {
    const has = ["merge-base", "--is-ancestor", base, branch];
    if ((await deps.git.run(has, repoPath)).code !== 0)
      return held(
        "push-failed",
        `${base} got new commits after this card's checks, so it has to be checked with them first`,
      );
  }
  const m = await deps.git.run(
    ["merge", "--no-ff", "--no-edit", branch],
    repoPath,
  );
  if (m.code !== 0) {
    await deps.git.run(["merge", "--abort"], repoPath);
    return held("merge-conflict", m.stdout.trim().slice(0, 300));
  }
  const p = await deps.git.run(["push", "origin", base], repoPath);
  if (p.code !== 0) return held("push-failed", p.stderr.trim().slice(0, 300));
  const sha = (
    await deps.git.run(["rev-parse", "HEAD"], repoPath)
  ).stdout.trim();
  return { kind: "merged", sha };
}
