import type {
  CardRunInput,
  CardRunResult,
  FixRoundKind,
  StackedOn,
  Gate,
  Outcome,
  OwnerAnswer,
  PipelineDeps,
  RunEvent,
} from "../pipeline/types.js";
import type {
  CardValidator,
  PreflightDeps,
  PreflightInput,
  PreflightReport,
} from "../preflight/types.js";
import type { BuildResult, CardSession } from "../pipeline/run-card.js";
import type { CleanupResult } from "./cleanup.js";
import type { Leftover, ProcessTable, SweepResult } from "./leftovers.js";

/**
 * Why a run ended. Only a budget (cards, time, review budget, usage limit), cards failing
 * one after another, or having no runnable card ends it; one held card never does.
 */
export type StopReason =
  | "complete"
  | "review-budget"
  | "card-cap"
  | "time-cap"
  | "usage-limit"
  /** Cards in a row failed on their own; the next ones likely would too. */
  | "failing"
  /** Develop diverged from origin, or resume found a merge it may not safely push. */
  | "develop-hold";

/** One approved card, in run order. `cardText` is kept so a resume can re-run preflight. */
export interface LoopCard {
  cardId: string;
  cardPath: string;
  cardText: string;
  filesInScope: string[];
  gate: Gate;
  /** Card ids that must be merged first (card `depends_on`). */
  dependsOn?: string[];
  /** Written by the fast lane, not committed anywhere yet (see CardRunInput.fast). */
  fast?: true;
}

/**
 * `run` -> (`pre-checked`: built and checked, waiting for the judge, refit 4.18) ->
 * `report` (outcome known, report not yet written) -> `cleanup` -> `done`.
 */
export type CardStep = "run" | "pre-checked" | "report" | "cleanup" | "done";

export interface CardState {
  card: LoopCard;
  status: "pending" | "running" | "done";
  step?: CardStep;
  outcome?: Outcome;
  cleanup?: CleanupResult;
  costUsd?: number;
  fixRounds?: number;
  fixRoundKinds?: FixRoundKind[];
  /** Non-blocking review findings. */
  notes?: string[];
  /** The skills its agents were given; empty when the card names none. */
  skills?: string[];
  lines?: number;
  /** The unmerged card it is built on. */
  stackedOn?: StackedOn;
  /** Builder's questions the owner answered; the card carries on in its own branch. */
  answers?: OwnerAnswer[];
  /** Pipeline retries after infrastructure trouble (at most one; preflight recovers once on its own). */
  retries?: number;
  /** What the loop did to recover from infrastructure trouble, in order. */
  recovered?: string[];
  /** Processes the card left running, and what the sweep found. */
  leftovers?: Leftover[];
  sweep?: SweepResult;
}

/** The content of `.rachetari/run.json`. Up to `lanes` cards are `running` at once. */
export interface RunState {
  v: 1;
  runId: string;
  startedAt: number;
  status: "running" | "stopped" | "complete";
  stopReason?: StopReason;
  /** Why, when the reason needs more than its name (develop-hold). */
  stopDetail?: string;
  /**
   * Cards and lines count only cards delivered (merged or PR opened). `agentRamGb` is the
   * most free RAM a card has used this run, measured; preflight needs that much free.
   */
  usage: { cards: number; reviewableLines: number; agentRamGb?: number };
  /** The most cards this run works on at once; a resume keeps it. */
  lanes?: number;
  cards: CardState[];
  /** Stash entries the runner made of a dirty main checkout; listed for the owner. */
  stashes?: string[];
}

export interface RunSummary {
  stopReason: StopReason;
  usage: RunState["usage"];
  costUsd: number;
  cards: Array<{
    cardId: string;
    outcome: Outcome | { kind: "not-run" };
    cleanup?: CleanupResult | undefined;
  }>;
  state: RunState;
}

/** Writes are atomic (temp file, then rename); reads return undefined for a missing file. */
export interface StateStore {
  writeAtomic(path: string, text: string): Promise<void>;
  readText(path: string): Promise<string | undefined>;
  /** Appends to a local record file (events, metrics); without it, no records are kept. */
  appendText?(path: string, text: string): Promise<void>;
}

export interface LoopInput {
  repoPath: string;
  rachetariJsonPath: string;
  cards: LoopCard[];
  /** Same shape as the per-card input's config (risk paths, models, commands). */
  config: CardRunInput["config"];
  limits?: { maxCards?: number; maxMinutes?: number };
  /** The most cards at once, 1 to 3. Default: a resumed run's own, else 3. */
  lanes?: number;
  validator?: CardValidator;
  machineJsonPath?: string;
  platform?: string;
  base?: string;
  /** Default `<repo>/.rachetari/run.json`. */
  statePath?: string;
  /** Default `<repo>/.rachetari/run-report.md`. */
  reportPath?: string;
  /** Default `<repo>/.rachetari/questions.md`: the batched list for the owner. */
  questionsPath?: string;
  runId?: string;
}

export interface LoopDeps {
  pipeline: PipelineDeps;
  preflight: PreflightDeps;
  store: StateStore;
  emit?: (event: RunEvent) => void;
  /** Finds and kills what a card left running; without it, no sweep. */
  procs?: ProcessTable;
  /** Default a real timer. */
  wait?: (ms: number) => Promise<void>;
  /** Test seams: default to the real `runCard`, `buildCard`, `attachCard` and `runPreflight`. */
  runCardFn?: (
    deps: PipelineDeps,
    input: CardRunInput,
  ) => Promise<CardRunResult>;
  buildCardFn?: (
    deps: PipelineDeps,
    input: CardRunInput,
  ) => Promise<BuildResult>;
  attachCardFn?: (
    deps: PipelineDeps,
    input: CardRunInput,
  ) => Promise<CardSession | undefined>;
  preflightFn?: (input: PreflightInput) => Promise<PreflightReport>;
}
