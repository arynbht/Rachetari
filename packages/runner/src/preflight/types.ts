export type CheckStatus = "pass" | "fail" | "warn";

/** One preflight check's outcome. `reason` is always set, also on a pass. */
export interface CheckResult {
  id: string;
  status: CheckStatus;
  reason: string;
  /** The review budget is used up: the run stops cleanly, unlike any other failure. */
  spent?: true;
}

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface GitRunner {
  run(args: string[], cwd: string): Promise<GitResult>;
}

/** Everything a check touches on the machine. */
export interface PreflightDeps {
  fs: {
    exists(path: string): Promise<boolean>;
    readText(path: string): Promise<string>;
  };
  git: GitRunner;
  os: {
    platform: string;
    homedir(): string;
    /** All-core CPU busy percent right now, 0 to 100. */
    cpuPercent(): Promise<number>;
    freeRamGb(): number;
  };
  /** The process environment (read only). */
  env: Readonly<Record<string, string | undefined>>;
}

/** The parts of `~/.rachetari/machine.json` the runner reads (kit/setup/machine.md). */
export interface MachineJson {
  version: number;
  slots: number;
  limitPercent: number;
  agent: { cpuPercent: number; ramGb: number };
}

/** The parts of `rachetari.json` the runner reads (kit/setup/rachetari-json.md). */
export interface RachetariJson {
  version: number;
  reviewBudget: {
    linesPerRun: number;
    cardsPerRun: number;
    minutesPerDay: number;
  };
  riskPaths: Record<string, string[]>;
  /**
   * The integration branch: the only branch a low card is merged into locally and pushed
   * (default `develop`; a trunk-based repo sets `main`). Any other base gets a PR.
   */
  integration?: string;
  /**
   * Names of test-scoped variables passed from the runner's environment to agents and
   * checks, such as `DATABASE_URL_TEST` (agent-env.ts). Never production secrets.
   */
  agentEnv?: { pass: string[] };
}

/** What this run has used so far. */
export interface RunUsage {
  /** Agents running now, on this machine. */
  runningAgents: number;
  reviewableLines: number;
  cards: number;
  /** The most free RAM one card has used this run, measured; absent until one has run. */
  agentRamGb?: number;
}

export interface CardValidation {
  valid: boolean;
  approved: boolean;
  /** Paths or globs from the card's "Files in scope". */
  filesInScope: string[];
  problems: string[];
  /** The card's "Skills" bullets as written; absent when the validator doesn't say. */
  skills?: string[];
}

export interface CardValidator {
  validate(cardText: string): CardValidation;
}

export interface PreflightInput {
  repoPath: string;
  /** Path to the committed rachetari.json. */
  rachetariJsonPath: string;
  cardText: string;
  usage: RunUsage;
  validator?: CardValidator;
  /** Overrides `<home>/.rachetari/machine.json`. */
  machineJsonPath?: string;
}

export interface PreflightReport {
  /** False when any check failed; warnings do not block. */
  ok: boolean;
  results: CheckResult[];
}
