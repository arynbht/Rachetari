import type {
  CardRunInput,
  CardRunResult,
  Gate,
  Outcome,
  PipelineDeps,
  RunEvent,
} from "../pipeline/types.js";
import type {
  CardValidator,
  PreflightDeps,
  PreflightInput,
  PreflightReport,
} from "../preflight/types.js";
import type { CleanupResult } from "./cleanup.js";

export type StopReason =
  | "complete"
  | "review-budget"
  | "card-cap"
  | "time-cap"
  | "usage-limit"
  | "infra-holds"
  /** Resume found a local-only develop merge it may not safely push. */
  | "develop-hold";

/** One approved card, in run order. `cardText` is kept so a resume can re-run preflight. */
export interface LoopCard {
  cardId: string;
  cardPath: string;
  cardText: string;
  filesInScope: string[];
  gate: Gate;
}

/** `run` -> `report` (outcome known, report not yet written) -> `cleanup` -> `done`. */
export type CardStep = "run" | "report" | "cleanup" | "done";

export interface CardState {
  card: LoopCard;
  status: "pending" | "running" | "done";
  step?: CardStep;
  outcome?: Outcome;
  cleanup?: CleanupResult;
  costUsd?: number;
  fixRounds?: number;
  lines?: number;
}

/** The content of `.rachetari/run.json`. */
export interface RunState {
  v: 1;
  runId: string;
  startedAt: number;
  status: "running" | "stopped" | "complete";
  stopReason?: StopReason;
  /** Why, when the reason needs more than its name (develop-hold). */
  stopDetail?: string;
  usage: { cards: number; reviewableLines: number };
  cards: CardState[];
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
}

export interface LoopInput {
  repoPath: string;
  rachetariJsonPath: string;
  cards: LoopCard[];
  /** Same shape as the per-card input's config (risk paths, models, commands). */
  config: CardRunInput["config"];
  limits?: { maxCards?: number; maxMinutes?: number };
  validator?: CardValidator;
  machineJsonPath?: string;
  platform?: string;
  base?: string;
  /** Default `<repo>/.rachetari/run.json`. */
  statePath?: string;
  /** Default `<repo>/.rachetari/run-report.md`. */
  reportPath?: string;
  runId?: string;
}

export interface LoopDeps {
  pipeline: PipelineDeps;
  preflight: PreflightDeps;
  store: StateStore;
  emit?: (event: RunEvent) => void;
  /** Test seams: default to the real `runCard` and `runPreflight`. */
  runCardFn?: (
    deps: PipelineDeps,
    input: CardRunInput,
  ) => Promise<CardRunResult>;
  preflightFn?: (input: PreflightInput) => Promise<PreflightReport>;
}
