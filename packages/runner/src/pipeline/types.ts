import type { LinkFs } from "./link-deps.js";
import type { AgentPermissionsConfig, Role } from "./permissions.js";
import type { Turns } from "./turns.js";
import type {
  GitResult,
  GitRunner,
  RachetariJson,
} from "../preflight/types.js";

export type ProcessResult = GitResult;

export interface ProcessSpec {
  bin: string;
  args: string[];
  cwd: string;
  /** Complete environment of the child (not merged with the parent's). */
  env?: Record<string, string>;
  /** Written to the child's stdin, then closed. */
  input?: string;
  timeoutMs: number;
  /** Told the child's pid once it starts. */
  onSpawn?: (pid: number) => void;
}

export interface ProcessRunner {
  run(spec: ProcessSpec): Promise<ProcessResult>;
}

export type { Role };

export interface RoleModel {
  model: string;
  effort: string;
}

export type AgentKind =
  "ok" | "usage-limit" | "max-turns" | "timeout" | "error" | "unparseable";

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreation: number;
}

export interface AgentResult {
  role: Role;
  kind: AgentKind;
  /** The agent's final text (the reviewer's verdict JSON, for one). */
  text: string;
  costUsd: number;
  tokens: TokenUsage;
  turns: number;
  durationMs: number;
  /** Set when kind is not ok. */
  error?: string;
}

export type FindingSeverity = "blocking" | "note";

export interface Finding {
  severity: FindingSeverity;
  /** `path:line` */
  where?: string | undefined;
  /** A failing test or command that shows the problem. */
  evidence?: string | undefined;
  /** The safety-floor rule it breaks (floor.ts); such a finding always blocks. */
  rule?: string | undefined;
  text: string;
}

/** The reviewer's verdict, bound to the commit it read. */
export interface Verdict {
  sha: string;
  approved: boolean;
  findings: Finding[];
}

export type DiffFindingKind =
  | "dependency"
  | "migration"
  | "risk-path"
  | "test-deleted"
  | "test-skipped"
  | "secret"
  | "ci-agent-config"
  | "out-of-scope";

export interface DiffFinding {
  kind: DiffFindingKind;
  path: string;
  detail: string;
  /**
   * A risky file the card's Files in scope name: the owner approved it with the card, so
   * it is no stop. The card is delivered as a PR that names it.
   */
  forOwner?: true;
}

export interface CheckRun {
  id: "setup" | "lint" | "typecheck" | "tests" | "e2e" | "scope" | "redesign";
  ok: boolean;
  /** Failures plus the tail only. */
  tail: string;
  /** True when the repo set this check's command to `[]` (skipped on purpose). */
  skipped?: boolean;
}

export interface ChecksReport {
  ok: boolean;
  runs: CheckRun[];
  /** Diff detectors that mean stop and ask (everything but out-of-scope and forOwner). */
  stopAndAsk: DiffFinding[];
  /** Findings the card planned (risky files it names): delivered as a PR naming them. */
  forOwner: DiffFinding[];
  /** Changed files outside Files in scope (evidence folders never count). */
  outOfScope: DiffFinding[];
}

/** Check commands as argv; each may be overridden from rachetari.json. */
export interface CheckCommands {
  lint: string[];
  typecheck: string[];
  tests: string[];
  /** Run in order in the card worktree before lint (compose up, migrate the test database). */
  setup?: string[][];
  /** One end-to-end command, run after tests. Absent: not run. */
  e2e?: string[];
  /** Saves pictures of a finished card (screenshots.ts). Never a check. Absent: not run. */
  screenshots?: string[];
}

export type Gate = "low" | "needs-you";

export type HeldReason =
  | "preflight"
  | "card-refused"
  | "worktree-failed"
  | "builder-failed"
  | "stop-and-ask"
  | "builder-question"
  | "out-of-scope"
  | "checks-failed-twice"
  | "review-blocked"
  | "review-unusable"
  | "head-moved-during-review"
  | "merge-conflict"
  | "integration-checks-failed"
  | "develop-not-checked-out"
  | "push-failed"
  | "pr-failed"
  | "over-budget"
  | "parent-held";

/**
 * What kind of problem held a card. Each class has its own handling:
 * - `infra`: the machine or remote, never the card. Clean up, retry once, then hold the card.
 * - `check`, `review`: the builder's. One fix round each, then hold the card.
 * - `scope`: a file outside Files in scope. Holds with the path named.
 * - `question`: a decision for the owner. Holds the card and its dependents.
 * - `blocked`: a card it depends on is held. Never built without it.
 * A non-blocking review finding is not a hold: it rides along as a note.
 */
export type HoldClass =
  "infra" | "check" | "review" | "scope" | "question" | "blocked";

export type Outcome =
  | { kind: "merged"; sha: string }
  | { kind: "pr-opened"; url: string }
  | { kind: "held"; reason: HeldReason; detail: string }
  | { kind: "stopped"; reason: "usage-limit" | "timeout"; detail: string };

export type FixRoundKind = "check" | "review";

export interface CardRunResult {
  cardId: string;
  outcome: Outcome;
  agents: AgentResult[];
  fixRounds: number;
  /** Why each fix round ran, in order. */
  fixRoundKinds?: FixRoundKind[];
  /** Non-blocking review findings: they go in the PR body, never hold the card. */
  notes?: string[];
  /** The skills the card's agents were given; empty when the card names none. */
  skills?: string[];
  /** The commit a reviewer approved, so a failed delivery is retried without a new review. */
  reviewedSha?: string;
  startedAt: number;
  endedAt: number;
}

export interface PrOpener {
  open(args: {
    cwd: string;
    branch: string;
    base: string;
    title: string;
    body: string;
  }): Promise<{ ok: true; url: string } | { ok: false; error: string }>;
}

export interface PipelineDeps {
  git: GitRunner;
  proc: ProcessRunner;
  fs: {
    readText(path: string): Promise<string>;
    /** Writes a whole file, creating its folder (the fast lane's card). */
    writeText?(path: string, text: string): Promise<void>;
  } & Partial<LinkFs>;
  /** Milliseconds since the epoch. */
  now(): number;
  prs: PrOpener;
  /** The runner's own environment, to build agent environments from. */
  env: Readonly<Record<string, string | undefined>>;
  /** Optional event hook; a throwing listener never stops a run. */
  emit?: (event: RunEvent) => void;
  /** Shared by the cards of a run that go side by side; absent for a card on its own. */
  turns?: Turns;
}

/** A question a builder stopped on, and the owner's answer in their own words. */
export interface OwnerAnswer {
  question: string;
  answer: string;
}

/** The unmerged card a card is built on, and its pull request. */
export interface StackedOn {
  branch: string;
  url: string;
}

export interface CardRunInput {
  repoPath: string;
  cardId: string;
  /** Repo-relative path of the card (CARD.md in the card's worktree). */
  cardPath: string;
  filesInScope: string[];
  gate: Gate;
  /** What this card's agents already cost in this run (a build before the judge), for the budget. */
  spentUsd?: number;
  /**
   * The fast lane (SCOPE.md): the runner wrote this card itself. Its text is committed as
   * the card branch's first commit, and a diff past the fast-lane size goes to the owner
   * as a PR instead of merging.
   */
  fast?: { cardText: string };
  /**
   * The questions this card stopped on that the owner has answered, oldest first. The
   * card then carries on in the worktree and branch it stopped in.
   */
  answers?: OwnerAnswer[];
  config: Pick<RachetariJson, "riskPaths" | "integration" | "agentEnv"> & {
    models?: { roles?: Partial<Record<Role, RoleModel>> };
    /** rachetari.json `budget`: a card whose agents cost more than `cardUsd` holds. */
    budget?: { cardUsd?: number };
    commands?: Partial<CheckCommands>;
    /** rachetari.json `agentPermissions` (see permissions.ts). */
    agentPermissions?: AgentPermissionsConfig;
    /** rachetari.json `deliver`. */
    deliver?: "merge" | "pr";
    /** rachetari.json `review`: each card judged as soon as it is built (default), or all at the end. */
    review?: "end" | "per-card";
  };
  platform?: string;
  /**
   * Default `develop`. A base other than `config.integration` (default `develop`) is
   * never merged into: every card on it is delivered as a PR.
   */
  base?: string;
  /**
   * Set when a card this one needs is still a pull request: this one is cut from that
   * branch and measured against it, and always ends as a pull request into `base`.
   */
  stackedOn?: StackedOn;
  /** `pr`: a reviewed low card opens a PR instead of merging. Default `merge`. */
  deliver?: "merge" | "pr";
  maxTurns?: { builder: number; reviewer: number };
  agentTimeoutMs?: number;
  checkTimeoutMs?: number;
}

export type RunEvent =
  | { type: "card-started"; cardId: string }
  | {
      type: "agent-started";
      cardId: string;
      role: Role;
      /** The skills the card names, which came with the brief; absent when none. */
      skills?: string[];
    }
  | {
      type: "agent-finished";
      cardId: string;
      role: Role;
      kind: AgentKind;
      costUsd: number;
    }
  | {
      type: "check-finished";
      cardId: string;
      ok: boolean;
      failed: string[];
      /** Checks the repo skipped on purpose (`[]` in rachetari.json); absent when none. */
      skipped?: string[];
    }
  | { type: "verdict"; cardId: string; approved: boolean; blocking: number }
  | { type: "merged"; cardId: string; sha: string }
  | { type: "pr-opened"; cardId: string; url: string }
  | { type: "held"; cardId: string; reason: string; detail: string }
  | { type: "question"; cardId: string; detail: string }
  | { type: "cleanup"; cardId: string; status: string; detail: string }
  | { type: "note"; cardId: string; detail: string }
  | { type: "usage-warning"; cardId: string; detail: string }
  | { type: "run-stopped"; reason: string };
