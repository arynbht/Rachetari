import { invokeAgent, DEFAULT_ROLE_MODELS } from "./agent.js";
import {
  describeChecks,
  failureTail,
  runChecks,
  skippedChecks,
} from "./checks.js";
import { mayRepush, REPUSH_BRANCH, syncDevelop } from "../loop/repush.js";
import { parseVerdict } from "./review.js";
import { emitSafely } from "./emit.js";
import type {
  AgentResult,
  CardRunInput,
  CardRunResult,
  ChecksReport,
  FixRoundKind,
  HeldReason,
  Outcome,
  PipelineDeps,
  Role,
  RoleModel,
  RunEvent,
  Verdict,
} from "./types.js";
import {
  diffSize,
  fastLaneGate,
  LEFT_FAST_LANE,
  sizedReviewer,
} from "./fast-lane.js";
import { floorText } from "./floor.js";
import { excludeLinkedDeps, linkDependencies, linkNote } from "./link-deps.js";
import { diffBase } from "./diff-base.js";
import { markCardDone } from "./mark-done.js";
import { describeFinding, prBody } from "./pr-body.js";
import { diffHold, stoppedLine } from "./diff-hold.js";
import { takeScreenshots } from "./screenshots.js";
import { answersBrief, openWorktree } from "./answered.js";
import { assertNotProtected, attachedWorktree } from "./worktree.js";
import { userChanges } from "../preflight/checks.js";

const DEFAULT_TURNS = { builder: 60, reviewer: 30 };
const MINUTE = 60_000;

function emit(deps: PipelineDeps, event: RunEvent): void {
  emitSafely(deps.emit, event);
}

const held = (reason: HeldReason, detail: string): Outcome => ({
  kind: "held",
  reason,
  detail,
});

/** How a card is delivered once reviewed: `low` cards merge, or open a PR. */
export type Delivery = "merge" | "pr";

/**
 * A card built and pre-checked, waiting for its review. Opaque to the loop:
 * it holds the card's worktree, its agents so far and its fix rounds.
 */
export interface CardSession {
  readonly cardId: string;
  /** The judge, then delivery. Never throws for an expected failure. */
  judgeAndDeliver(): Promise<CardRunResult>;
  /** Delivery alone, for a commit a reviewer already approved. */
  deliver(reviewedSha: string): Promise<CardRunResult>;
}

export type BuildResult =
  | { stage: "pre-checked"; session: CardSession }
  | { stage: "done"; result: CardRunResult };

type ReadRole = (role: Role) => Promise<string>;

/**
 * The runner's role file is `.claude/agents/rachetari-<role>.md`, so a repo's own
 * `builder.md` (an interactive subagent, say) is never mistaken for it. Repos set up
 * before that name have only `<role>.md`, which is read instead.
 */
export async function readRoleFile(
  fs: PipelineDeps["fs"],
  repoPath: string,
  role: Role,
): Promise<string> {
  const dir = `${repoPath}/.claude/agents`;
  try {
    return await fs.readText(`${dir}/rachetari-${role}.md`);
  } catch {
    return fs.readText(`${dir}/${role}.md`);
  }
}

const defaultReadRole =
  (deps: PipelineDeps, input: CardRunInput): ReadRole =>
  (role) =>
    readRoleFile(deps.fs, input.repoPath, role);

/**
 * One card, start to outcome. Stages:
 * worktree -> fresh builder -> checks -> (one check fix round, fresh builder) -> fresh
 * reviewer bound to the commit -> (on a block, one review fix round, then a fresh
 * reviewer) -> merge the base in and re-check -> deliver: a needs-you card (or any card
 * with `deliver: "pr"`, or any card on a base that is not the integration branch) opens a
 * PR, a low card merges --no-ff and pushes. Never throws for an expected failure; the
 * outcome says why.
 */
export async function runCard(
  deps: PipelineDeps,
  input: CardRunInput,
  readRole: ReadRole = defaultReadRole(deps, input),
): Promise<CardRunResult> {
  const built = await buildCard(deps, input, readRole);
  return built.stage === "done"
    ? built.result
    : built.session.judgeAndDeliver();
}

/**
 * The first half: worktree, builder, checks and the check fix round. A card
 * that passes is pre-checked and waits, in its worktree, for `judgeAndDeliver`.
 */
export async function buildCard(
  deps: PipelineDeps,
  input: CardRunInput,
  readRole: ReadRole = defaultReadRole(deps, input),
): Promise<BuildResult> {
  const startedAt = deps.now();
  const early = (outcome: Outcome): BuildResult => ({
    stage: "done",
    result: {
      cardId: input.cardId,
      outcome,
      agents: [],
      fixRounds: 0,
      startedAt,
      endedAt: deps.now(),
    },
  });
  const wt = await openWorktree(deps, input);
  if (!wt.ok) return early(held("worktree-failed", wt.error));
  const platform = input.platform ?? process.platform;
  await linkIntoWorktree(deps, input, wt.path, platform);
  return openSession(deps, input, readRole, wt, startedAt).build();
}

/**
 * Picks a pre-checked card up again after a restart: its worktree and branch are still
 * there. Undefined when they are not, and the card has to be built again.
 */
export async function attachCard(
  deps: PipelineDeps,
  input: CardRunInput,
  readRole: ReadRole = defaultReadRole(deps, input),
): Promise<CardSession | undefined> {
  const wt = await attachedWorktree(deps.git, input.repoPath, input.cardId);
  return wt && openSession(deps, input, readRole, wt, deps.now()).session;
}

/** The outcome a finished agent leaves its card with, or undefined when the card goes on. */
function outcomeOfAgent(
  input: CardRunInput,
  r: AgentResult,
  spentUsd: number,
): Outcome | undefined {
  const asked = r.role === "builder" ? stoppedLine(r.text) : undefined;
  if (r.kind === "ok" && asked)
    return held(
      "builder-question",
      `${asked} (the question is under "Questions for me" in ${input.cardPath} on card/${input.cardId})`,
    );
  const cap = input.config.budget?.cardUsd;
  const capped = r.kind === "error" && cap !== undefined && spentUsd >= cap;
  if (capped || (r.kind === "ok" && cap !== undefined && spentUsd > cap))
    return held(
      "over-budget",
      `the agents cost $${spentUsd.toFixed(2)}, over budget.cardUsd $${cap.toFixed(2)} (${capped ? `the ${r.role} was stopped before it finished; its uncommitted work is in the card's worktree` : `the work is on card/${input.cardId}`})`,
    );
  if (r.kind === "ok") return undefined;
  const detail = `${r.role}: ${r.error ?? r.kind}`;
  if (r.kind === "usage-limit")
    return { kind: "stopped", reason: "usage-limit", detail };
  if (r.kind === "timeout")
    return { kind: "stopped", reason: "timeout", detail };
  return held("builder-failed", detail);
}

function openSession(
  deps: PipelineDeps,
  input: CardRunInput,
  readRole: ReadRole,
  wt: { path: string; branch: string },
  startedAt: number,
) {
  const agents: AgentResult[] = [];
  const fixRoundKinds: FixRoundKind[] = [];
  const notes: string[] = [];
  const base = input.base ?? "develop";
  const integration = input.config.integration ?? REPUSH_BRANCH;
  const platform = input.platform ?? process.platform;
  const { path: cwd, branch } = wt;

  const finish = (outcome: Outcome): CardRunResult => ({
    cardId: input.cardId,
    outcome,
    agents,
    fixRounds: fixRoundKinds.length,
    ...(fixRoundKinds.length > 0 ? { fixRoundKinds } : {}),
    ...(notes.length > 0 ? { notes } : {}),
    startedAt,
    endedAt: deps.now(),
  });

  const pictured = (r: CardRunResult) => takeScreenshots(deps, input, cwd, r);

  const cap = input.config.budget?.cardUsd;
  const spentUsd = () =>
    (input.spentUsd ?? 0) + agents.reduce((sum, a) => sum + a.costUsd, 0);
  const agent = async (
    role: Role,
    brief: string,
    sized?: RoleModel,
  ): Promise<AgentResult> => {
    const roleModel =
      input.config.models?.roles?.[role] ?? sized ?? DEFAULT_ROLE_MODELS[role];
    emit(deps, { type: "agent-started", cardId: input.cardId, role });
    const r = await invokeAgent({
      role,
      cwd,
      roleText:
        role === "reviewer"
          ? `${await readRole(role)}\n\n${floorText()}`
          : await readRole(role),
      brief,
      roleModel,
      maxTurns: (input.maxTurns ?? DEFAULT_TURNS)[role],
      // At least a cent: `claude` refuses a cap of 0.
      maxBudgetUsd:
        cap === undefined ? undefined : Math.max(0.01, cap - spentUsd()),
      timeoutMs: input.agentTimeoutMs ?? 30 * MINUTE,
      env: deps.env,
      envPass: input.config.agentEnv?.pass,
      ...(input.config.agentPermissions
        ? { permissions: input.config.agentPermissions }
        : {}),
      commands: input.config.commands,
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
  const agentStop = (r: AgentResult): Outcome | undefined =>
    outcomeOfAgent(input, r, spentUsd());
  const checks = async (): Promise<ChecksReport> => {
    const rep = await runChecks(deps, {
      cwd,
      base,
      filesInScope: input.filesInScope,
      riskPaths: input.config.riskPaths,
      commands: input.config.commands,
      envPass: input.config.agentEnv?.pass,
      platform,
      cardPath: input.cardPath,
      timeoutMs: input.checkTimeoutMs ?? 20 * MINUTE,
    });
    emit(deps, {
      type: "check-finished",
      cardId: input.cardId,
      ok: rep.ok,
      failed: rep.runs.filter((x) => !x.ok).map((x) => x.id),
      ...(skippedChecks(rep).length > 0 ? { skipped: skippedChecks(rep) } : {}),
    });
    return rep;
  };
  const commitLeftovers = async (msg: string): Promise<Outcome | undefined> => {
    const s = await deps.git.run(["status", "--porcelain"], cwd);
    if (s.stdout.trim() === "") return undefined;
    for (const args of [
      ["add", "-A"],
      ["commit", "-m", msg],
    ]) {
      const r = await deps.git.run(args, cwd);
      if (r.code !== 0)
        return held(
          "builder-failed",
          `git ${args[0]} of the builder's leftovers failed${r.timedOut ? " (timed out)" : ""}: ${r.stderr.trim().slice(0, 300)}`,
        );
    }
    return undefined;
  };
  const head = async (): Promise<string> =>
    (await deps.git.run(["rev-parse", "HEAD"], cwd)).stdout.trim();
  const checkLines = describeChecks(platform, input.config.commands, base);
  const brief = (extra = "", against = base) =>
    `Card: ${input.cardPath}\nCard id: ${input.cardId}\nWorktree: ${cwd}\nBranch: ${branch}\nBase: ${against}\nChecks the runner runs after you:\n${checkLines}${answersBrief(input.answers)}${extra}`;

  const fixRound = async (
    kind: FixRoundKind,
    why: string,
  ): Promise<Outcome | undefined> => {
    fixRoundKinds.push(kind);
    const fb = await agent("builder", brief(`\nFix round (${kind}): ${why}`));
    const s = agentStop(fb);
    if (s) return s;
    const uncommitted = await commitLeftovers(
      `card ${input.cardId}: ${kind} fix round`,
    );
    if (uncommitted) return uncommitted;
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

  const build = async (): Promise<BuildResult> => {
    const done = async (o: Outcome): Promise<BuildResult> => ({
      stage: "done",
      result: await pictured(finish(o)),
    });
    const b = await agent("builder", brief());
    const stop = agentStop(b);
    if (stop) return done(stop);
    const uncommitted = await commitLeftovers(
      `card ${input.cardId}: builder changes`,
    );
    if (uncommitted) return done(uncommitted);
    const report = await checks();
    const first = diffHold(report);
    if (first) return done(first);
    if (!report.ok) {
      const o = await fixRound(
        "check",
        `the checks failed.\n${failureTail(report)}`,
      );
      if (o) return done(o);
    }
    return { stage: "pre-checked", session };
  };

  let gate = input.gate;
  const judge = async (): Promise<{ sha: string } | { outcome: Outcome }> => {
    const against = await diffBase(deps.git, cwd, base);
    const size = await diffSize(deps.git, cwd, against, input.cardPath);
    const fastGate = fastLaneGate({ fast: input.fast, gate }, size);
    gate = fastGate.gate;
    if (fastGate.note) notes.push(fastGate.note);
    const sized = sizedReviewer(size);
    for (;;) {
      const sha = await head();
      const r = await agent(
        "reviewer",
        brief(`\nCommit to review: ${sha}`, against),
        sized,
      );
      const stop = agentStop(r);
      if (stop) return { outcome: stop };
      const verdict: Verdict | undefined = parseVerdict(r.text, sha);
      if (!verdict)
        return { outcome: held("review-unusable", "no readable verdict") };
      const blocking = verdict.findings.filter(
        (f) => f.severity === "blocking",
      );
      emit(deps, {
        type: "verdict",
        cardId: input.cardId,
        approved: verdict.approved,
        blocking: blocking.length,
      });
      if ((await head()) !== sha)
        return {
          outcome: held(
            "head-moved-during-review",
            `verdict is for ${sha}, branch moved`,
          ),
        };
      const kept = notes.filter((n) => n.startsWith(LEFT_FAST_LANE));
      notes.splice(
        0,
        notes.length,
        ...kept,
        ...verdict.findings
          .filter((f) => f.severity !== "blocking")
          .map(describeFinding),
      );
      if (verdict.approved) return { sha };
      const findings = blocking.map(describeFinding).join("\n");
      if (fixRoundKinds.includes("review"))
        return { outcome: held("review-blocked", findings) };
      const o = await fixRound(
        "review",
        `the reviewer blocked commit ${sha}. Fix these findings, and only these:\n${findings}`,
      );
      if (o) return { outcome: o };
    }
  };

  const deliver = async (reviewedSha: string): Promise<Outcome> => {
    const fetched = await deps.git.run(["fetch", "origin", base], cwd);
    const target = fetched.code === 0 ? `origin/${base}` : base;
    const merged = await deps.git.run(["merge", "--no-edit", target], cwd);
    if (merged.code !== 0) {
      await deps.git.run(["merge", "--abort"], cwd);
      return held("merge-conflict", merged.stdout.trim().slice(0, 300));
    }
    const again = await checks();
    if (!again.ok)
      return held(
        "integration-checks-failed",
        [
          ...again.stopAndAsk.map((f) => `${f.kind}: ${f.path}`),
          failureTail(again),
        ]
          .filter(Boolean)
          .join("\n"),
      );
    const about = await markCardDone(deps, input, cwd);
    if (
      gate === "needs-you" ||
      input.deliver === "pr" ||
      again.forOwner.length > 0 ||
      !mayRepush(base, integration)
    )
      return openPullRequest(deps, {
        cwd,
        branch,
        base,
        title: `card ${input.cardId}${about ? `: ${about}` : ""}`,
        body: prBody(
          { cardPath: input.cardPath, gate, base },
          reviewedSha,
          fixRoundKinds,
          notes,
          again.forOwner,
        ),
      });
    return mergeLow(deps, input.repoPath, branch, base, integration);
  };

  const session: CardSession = {
    cardId: input.cardId,
    async judgeAndDeliver() {
      const j = await judge();
      if ("outcome" in j) return pictured(finish(j.outcome));
      const r = await pictured(finish(await deliver(j.sha)));
      return { ...r, reviewedSha: j.sha };
    },
    async deliver(reviewedSha) {
      const r = await pictured(finish(await deliver(reviewedSha)));
      return { ...r, reviewedSha };
    },
  };
  return { build, session };
}

async function linkIntoWorktree(
  deps: PipelineDeps,
  input: CardRunInput,
  cwd: string,
  platform: string,
): Promise<void> {
  const link = await linkDependencies(deps.fs, input.repoPath, cwd, platform);
  if (link.status === "linked")
    await excludeLinkedDeps(deps.fs, deps.git, cwd, !!link.packages);
  const detail = linkNote(link);
  if (detail) emit(deps, { type: "note", cardId: input.cardId, detail });
}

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
