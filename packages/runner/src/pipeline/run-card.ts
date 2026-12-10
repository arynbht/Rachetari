import { invokeAgent, DEFAULT_ROLE_MODELS } from "./agent.js";
import { failureTail, runChecks, skippedChecks } from "./checks.js";
import { syncDevelop } from "../loop/repush.js";
import { parseVerdict } from "./review.js";
import type {
  AgentResult,
  CardRunInput,
  CardRunResult,
  ChecksReport,
  Finding,
  FixRoundKind,
  HeldReason,
  Outcome,
  PipelineDeps,
  Role,
  RunEvent,
  Verdict,
} from "./types.js";
import { linkDependencies } from "./link-deps.js";
import { assertNotProtected, createWorktree } from "./worktree.js";
import { userChanges } from "../preflight/checks.js";

const DEFAULT_TURNS = { builder: 60, reviewer: 30 };
const MINUTE = 60_000;

function emit(deps: PipelineDeps, event: RunEvent): void {
  try {
    deps.emit?.(event);
  } catch {
    // a listener must never break a run
  }
}

const held = (reason: HeldReason, detail: string): Outcome => ({
  kind: "held",
  reason,
  detail,
});

/**
 * One card, start to outcome (refit 4.2). Every effect is in `deps`. Stages:
 * worktree -> fresh builder -> checks -> (one check fix round, fresh builder) -> fresh
 * reviewer bound to the commit -> (on a block, one review fix round, then a fresh
 * reviewer) -> merge develop in and re-check -> low: merge --no-ff and push, needs-you:
 * open the PR. Never throws for an expected failure; the outcome says why.
 */
export async function runCard(
  deps: PipelineDeps,
  input: CardRunInput,
  readRole: (role: Role) => Promise<string> = (role) =>
    deps.fs.readText(`${input.repoPath}/.claude/agents/${role}.md`),
): Promise<CardRunResult> {
  const startedAt = deps.now();
  const agents: AgentResult[] = [];
  let fixRounds = 0;
  const fixRoundKinds: FixRoundKind[] = [];
  const notes: string[] = [];
  const base = input.base ?? "develop";
  const platform = input.platform ?? process.platform;

  const finish = (outcome: Outcome): CardRunResult => ({
    cardId: input.cardId,
    outcome,
    agents,
    fixRounds,
    ...(fixRoundKinds.length > 0 ? { fixRoundKinds } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    startedAt,
    endedAt: deps.now(),
  });

  try {
    assertNotProtected(base);
  } catch (e) {
    return finish(held("preflight", (e as Error).message));
  }

  const wt = await createWorktree(deps.git, input.repoPath, input.cardId, base);
  if (!wt.ok) return finish(held("worktree-failed", wt.error));
  const { path: cwd, branch } = wt;

  await linkIntoWorktree(deps, input, cwd, platform);

  const agent = async (role: Role, brief: string): Promise<AgentResult> => {
    const roleModel =
      input.config.models?.roles?.[role] ?? DEFAULT_ROLE_MODELS[role];
    emit(deps, { type: "agent-started", cardId: input.cardId, role });
    const r = await invokeAgent({
      role,
      cwd,
      roleText: await readRole(role),
      brief,
      roleModel,
      maxTurns: (input.maxTurns ?? DEFAULT_TURNS)[role],
      timeoutMs: input.agentTimeoutMs ?? 30 * MINUTE,
      env: deps.env,
      ...(input.config.agentPermissions
        ? { permissions: input.config.agentPermissions }
        : {}),
      now: deps.now,
      proc: deps.proc,
    });
    agents.push(r);
    emit(deps, {
      type: "agent-finished",
      cardId: input.cardId,
      role,
      kind: r.kind,
      costUsd: r.costUsd,
    });
    return r;
  };
  /**
   * A non-ok agent ends the card: usage-limit and timeout stop the run, the rest hold. A
   * builder that stopped to ask (its report has a `STOPPED:` line) holds on its question.
   */
  const agentStop = (r: AgentResult): Outcome | undefined => {
    const asked = r.role === "builder" ? stoppedLine(r.text) : undefined;
    if (r.kind === "ok" && asked)
      return held(
        "builder-question",
        `${asked} (the question is under "Questions for me" in ${input.cardPath} on card/${input.cardId})`,
      );
    if (r.kind === "ok") return undefined;
    const detail = `${r.role}: ${r.error ?? r.kind}`;
    if (r.kind === "usage-limit")
      return { kind: "stopped", reason: "usage-limit", detail };
    if (r.kind === "timeout")
      return { kind: "stopped", reason: "timeout", detail };
    return held("builder-failed", detail);
  };
  const checks = async (): Promise<ChecksReport> => {
    const rep = await runChecksFor();
    emit(deps, {
      type: "check-finished",
      cardId: input.cardId,
      ok: rep.ok,
      failed: rep.runs.filter((x) => !x.ok).map((x) => x.id),
      ...(skippedChecks(rep).length > 0 ? { skipped: skippedChecks(rep) } : {}),
    });
    return rep;
  };
  const runChecksFor = (): Promise<ChecksReport> =>
    runChecks(deps, {
      cwd,
      base,
      filesInScope: input.filesInScope,
      riskPaths: input.config.riskPaths,
      commands: input.config.commands,
      platform,
      cardPath: input.cardPath,
      timeoutMs: input.checkTimeoutMs ?? 20 * MINUTE,
    });
  /** Commits what an agent left uncommitted, so the diff and the sha cover it. */
  const commitLeftovers = async (msg: string): Promise<void> => {
    const s = await deps.git.run(["status", "--porcelain"], cwd);
    if (s.stdout.trim() === "") return;
    await deps.git.run(["add", "-A"], cwd);
    await deps.git.run(["commit", "-m", msg], cwd);
  };
  const head = async (): Promise<string> =>
    (await deps.git.run(["rev-parse", "HEAD"], cwd)).stdout.trim();

  // 2. Fresh builder.
  const brief = (extra = "") =>
    `Card: ${input.cardPath}\nCard id: ${input.cardId}\nWorktree: ${cwd}\nBranch: ${branch}\nBase: ${base}${extra}`;
  const b = await agent("builder", brief());
  let stop = agentStop(b);
  if (stop) return finish(stop);
  await commitLeftovers(`card ${input.cardId}: builder changes`);

  /**
   * One fix round by a fresh builder, then the checks again. Returns the hold when the
   * checks still fail or the fix needs the owner; undefined when the card can go on.
   */
  const fixRound = async (
    kind: FixRoundKind,
    why: string,
  ): Promise<Outcome | undefined> => {
    fixRoundKinds.push(kind);
    fixRounds = fixRoundKinds.length;
    const fb = await agent("builder", brief(`\nFix round (${kind}): ${why}`));
    const s = agentStop(fb);
    if (s) return s;
    await commitLeftovers(`card ${input.cardId}: ${kind} fix round`);
    const rep = await checks();
    return (
      diffHold(rep) ??
      (rep.ok
        ? undefined
        : held(
            "checks-failed-twice",
            `after the ${kind} fix round:\n${failureTail(rep)}`,
          ))
    );
  };

  // 3-4. Checks; a question or a file out of scope holds, a failure gets one fix round.
  const report = await checks();
  const first = diffHold(report);
  if (first) return finish(first);
  if (!report.ok) {
    const o = await fixRound(
      "check",
      `the checks failed.\n${failureTail(report)}`,
    );
    if (o) return finish(o);
  }

  // 5. Fresh reviewer, verdict bound to the commit. A block gets one fix round, then a
  // fresh reviewer; a second block holds the card.
  let reviewedSha: string;
  for (;;) {
    reviewedSha = await head();
    const r = await agent(
      "reviewer",
      brief(`\nCommit to review: ${reviewedSha}`),
    );
    stop = agentStop(r);
    if (stop) return finish(stop);
    const verdict: Verdict | undefined = parseVerdict(r.text, reviewedSha);
    if (!verdict) return finish(held("review-unusable", "no readable verdict"));
    const blocking = verdict.findings.filter((f) => f.severity === "blocking");
    emit(deps, {
      type: "verdict",
      cardId: input.cardId,
      approved: verdict.approved,
      blocking: blocking.length,
    });
    if ((await head()) !== reviewedSha)
      return finish(
        held(
          "head-moved-during-review",
          `verdict is for ${reviewedSha}, branch moved`,
        ),
      );
    notes.splice(
      0,
      notes.length,
      ...verdict.findings
        .filter((f) => f.severity !== "blocking")
        .map(describeFinding),
    );
    if (verdict.approved) break;
    const findings = blocking.map(describeFinding).join("\n");
    if (fixRoundKinds.includes("review"))
      return finish(held("review-blocked", findings));
    const o = await fixRound(
      "review",
      `the reviewer blocked commit ${reviewedSha}. Fix these findings, and only these:\n${findings}`,
    );
    if (o) return finish(o);
  }

  // 6. Integration: develop into the card branch, then the checks again.
  const merged = await deps.git.run(["merge", "--no-edit", base], cwd);
  if (merged.code !== 0) {
    await deps.git.run(["merge", "--abort"], cwd);
    return finish(held("merge-conflict", merged.stdout.trim().slice(0, 300)));
  }
  const again = await checks();
  if (!again.ok)
    return finish(
      held(
        "integration-checks-failed",
        [
          ...again.stopAndAsk.map((f) => `${f.kind}: ${f.path}`),
          failureTail(again),
        ]
          .filter(Boolean)
          .join("\n"),
      ),
    );

  // 7. Deliver.
  if (input.gate === "needs-you")
    return finish(
      await openPullRequest(deps, {
        cwd,
        branch,
        base,
        title: `card ${input.cardId}`,
        body: prBody(input.cardPath, reviewedSha, fixRoundKinds, notes),
      }),
    );
  return finish(await mergeLow(deps, input.repoPath, branch, base));
}

/** The fresh worktree has no node_modules; link the main checkout's so the checks can run. */
async function linkIntoWorktree(
  deps: PipelineDeps,
  input: CardRunInput,
  cwd: string,
  platform: string,
): Promise<void> {
  const link = await linkDependencies(deps.fs, input.repoPath, cwd, platform);
  if (link.status === "none" || link.status === "failed")
    emit(deps, {
      type: "note",
      cardId: input.cardId,
      detail: `dependencies not linked: ${link.detail}`,
    });
}

/** Needs-you cards: push the card branch and open the PR. The runner never merges it. */
async function openPullRequest(
  deps: PipelineDeps,
  a: { cwd: string; branch: string; base: string; title: string; body: string },
): Promise<Outcome> {
  const push = await deps.git.run(["push", "-u", "origin", a.branch], a.cwd);
  if (push.code !== 0)
    return held("push-failed", push.stderr.trim().slice(0, 300));
  const pr = await deps.prs.open(a);
  return pr.ok
    ? { kind: "pr-opened", url: pr.url }
    : held("pr-failed", pr.error);
}

/** The builder's `STOPPED: ...` line (its role file's way to stop and ask), if any. */
function stoppedLine(text: string): string | undefined {
  return /^\s*STOPPED:\s*(.+)$/m.exec(text)?.[1]?.trim();
}

/** A diff that needs the owner (question) or touches a file out of scope (scope). */
function diffHold(report: ChecksReport): Outcome | undefined {
  if (report.stopAndAsk.length > 0)
    return held(
      "stop-and-ask",
      report.stopAndAsk
        .map((f) => `${f.kind}: ${f.path} (${f.detail})`)
        .join("\n"),
    );
  if (report.outOfScope.length > 0)
    return held(
      "out-of-scope",
      `outside Files in scope: ${report.outOfScope.map((f) => f.path).join(", ")}`,
    );
  return undefined;
}

const describeFinding = (f: Finding): string =>
  [f.where ? `${f.where}: ` : "", f.text, f.evidence ? ` (${f.evidence})` : ""]
    .join("")
    .trim();

function prBody(
  cardPath: string,
  sha: string,
  rounds: FixRoundKind[],
  notes: string[],
): string {
  const lines = [`Card: ${cardPath}`, `Reviewed commit: ${sha}`];
  if (rounds.length > 0) lines.push(`Fix rounds: ${rounds.join(", ")}`);
  if (notes.length > 0)
    lines.push(
      "",
      "Notes from review (not blocking):",
      ...notes.map((n) => `- ${n}`),
    );
  return lines.join("\n");
}

/**
 * The low-card merge: a local `merge --no-ff` into develop, then a push. This is not
 * `gh pr merge`. It refuses main and staging, and needs develop checked out and clean.
 * The loop calls it again, alone, to retry a reviewed card whose merge hit machine trouble.
 */
export async function mergeLow(
  deps: PipelineDeps,
  repoPath: string,
  branch: string,
  base: string,
): Promise<Outcome> {
  try {
    assertNotProtected(base);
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
  // The runner's own `.rachetari/` state is not a change (the trial's F5, here too).
  const changed = userChanges(dirty.stdout);
  if (changed.length > 0)
    return held(
      "develop-not-checked-out",
      `main checkout has uncommitted changes, first: ${changed[0]}`,
    );
  // Fetch, then the repush rule: origin/develop must already be in local develop, so the
  // push below can only be a fast-forward. Otherwise hold, merge nothing, push nothing.
  const sync = await syncDevelop(deps.git, { repoPath, base });
  if (sync.status !== "up-to-date")
    return held("push-failed", `not pushing ${base}: ${sync.detail}`);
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
