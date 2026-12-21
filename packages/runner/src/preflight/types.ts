export type CheckStatus = "pass" | "fail" | "warn";

/** One preflight check's outcome. `reason` is always set, also on a pass. */
export interface CheckResult {
  id: string;
  status: CheckStatus;
  reason: string;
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

/** Everything a check touches on the machine, so tests need no real one. */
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

/** Card validity per refit 5.4, which does not exist yet: the runner takes this. */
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
