import type { GitRunner } from "../preflight/types.js";
import { runChecks, skippedChecks } from "./checks.js";
import { diffBase } from "./diff-base.js";
import { emitSafely } from "./emit.js";
import { checkRedesign, REDESIGN_CHECK } from "./recolor/check.js";
import type {
  CardRunInput,
  ChecksReport,
  PipelineDeps,
  Role,
} from "./types.js";

/**
 * What the brief says above the list of checks. Each card's checks ran up to five times
 * in one trial, 26% of the run: the builder twice, the reviewer on a commit the
 * runner had just passed, and the runner itself.
 */
export const CHECKS_FOR: Record<Role, string> = {
  builder:
    "Checks the runner runs after you. While you build, run only the tests of the files you change. Run these once, at the end; that run also counts for a criterion that asks for them or for all tests:",
  reviewer:
    "The runner ran these on this commit and they passed. Don't run them, or the whole test suite, again: a criterion that asks for them is met. When a criterion asks for something else too, such as a build, run only that part. Run a single test file when it settles a doubt about the code:",
};

const MINUTE = 60_000;

/**
 * The runner's checks on one card's worktree, and what they last passed on. A card that
 * is a redesign is also refused when its diff is the old design in new colours.
 */
export function createCardChecks(
  deps: PipelineDeps,
  input: CardRunInput,
  at: { cwd: string; base: string; platform: string },
  isRedesign: () => Promise<boolean> = () => Promise.resolve(false),
) {
  const { cwd, base } = at;
  let passed: { tree: string | undefined; report: ChecksReport } | undefined;

  const withRedesign = async (report: ChecksReport): Promise<ChecksReport> => {
    if (!(await isRedesign())) return report;
    const v = await checkRedesign(deps.git, cwd, base, input.cardPath);
    if (!v.judged) {
      emitSafely(deps.emit, {
        type: "note",
        cardId: input.cardId,
        detail: `the redesign check could not judge this card (${v.why}); its reviewer does`,
      });
      return report;
    }
    return {
      ...report,
      ok: report.ok && v.ok,
      runs: [...report.runs, { id: REDESIGN_CHECK, ok: v.ok, tail: v.why }],
    };
  };

  const checks = async (): Promise<ChecksReport> => {
    const own = await runChecks(deps, {
      ...at,
      filesInScope: input.filesInScope,
      riskPaths: input.config.riskPaths,
      commands: input.config.commands,
      envPass: input.config.agentEnv?.pass,
      cardPath: input.cardPath,
      timeoutMs: input.checkTimeoutMs ?? 20 * MINUTE,
    });
    const report = await withRedesign(own);
    const skipped = skippedChecks(report);
    emitSafely(deps.emit, {
      type: "check-finished",
      cardId: input.cardId,
      ok: report.ok,
      failed: report.runs.filter((x) => !x.ok).map((x) => x.id),
      ...(skipped.length > 0 ? { skipped } : {}),
    });
    passed = report.ok
      ? { tree: await treeUnderCheck(deps.git, cwd, base), report }
      : undefined;
    return report;
  };

  /** The checks, unless they passed on exactly this tree already: then that report. */
  const checksOnce = async (): Promise<ChecksReport> => {
    const tree = passed?.tree;
    if (
      !passed ||
      !tree ||
      tree !== (await treeUnderCheck(deps.git, cwd, base))
    )
      return checks();
    emitSafely(deps.emit, {
      type: "note",
      cardId: input.cardId,
      detail: `${base} has not moved since the checks passed on this commit, so they are not run again`,
    });
    return passed.report;
  };

  return { checks, checksOnce };
}

/**
 * Names exactly what the checks judge: the commit, and the point of the base its changes
 * are measured from. Two equal names are the same files and the same diff. Undefined when
 * that can't be told: uncommitted changes, or git doesn't answer.
 */
async function treeUnderCheck(
  git: GitRunner,
  cwd: string,
  base: string,
): Promise<string | undefined> {
  const dirty = await git.run(["status", "--porcelain"], cwd);
  if (dirty.code !== 0 || dirty.stdout.trim() !== "") return undefined;
  const against = await diffBase(git, cwd, base);
  const head = await git.run(["rev-parse", "HEAD"], cwd);
  const fork = await git.run(["merge-base", against, "HEAD"], cwd);
  const commit = head.stdout.trim();
  return head.code === 0 && fork.code === 0 && commit !== ""
    ? `${commit} from ${fork.stdout.trim()}`
    : undefined;
}
