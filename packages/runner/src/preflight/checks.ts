import { dirname, join, parse } from "node:path";

import picomatch from "picomatch";

import { defaultCardValidator } from "./card.js";
import { steersAgents } from "./steers.js";
import type {
  CardValidator,
  CheckResult,
  MachineJson,
  PreflightDeps,
  RachetariJson,
  RunUsage,
} from "./types.js";

const pass = (id: string, reason: string): CheckResult => ({
  id,
  status: "pass",
  reason,
});
const fail = (id: string, reason: string): CheckResult => ({
  id,
  status: "fail",
  reason,
});

/** The repo's drive is mounted: E: is a Dev Drive that a restart detaches. */
export async function checkDrive(
  deps: PreflightDeps,
  repoPath: string,
): Promise<CheckResult> {
  const id = "drive";
  const root = parse(repoPath).root;
  if (root && !(await deps.fs.exists(root)))
    return fail(id, `drive ${root} is not mounted`);
  if (!(await deps.fs.exists(repoPath)))
    return fail(id, `${repoPath} does not exist`);
  return pass(id, `${repoPath} is reachable`);
}

/**
 * The changes in `git status --porcelain` output that are someone's work: the runner's
 * own state folder (run.json, the report, the question list) never counts.
 */
export function userChanges(porcelain: string): string[] {
  return porcelain
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "" && !l.startsWith("?? .rachetari/"));
}

/** The main checkout has no uncommitted changes (`git status --porcelain`). */
export async function checkCleanCheckout(
  deps: PreflightDeps,
  repoPath: string,
): Promise<CheckResult> {
  const id = "clean-checkout";
  const r = await deps.git.run(["status", "--porcelain"], repoPath);
  if (r.timedOut) return fail(id, "git status timed out");
  if (r.code !== 0)
    return fail(id, `git status failed: ${r.stderr.trim().slice(0, 200)}`);
  const changed = userChanges(r.stdout);
  if (changed.length > 0)
    return fail(
      id,
      `${changed.length} uncommitted change(s), first: ${changed[0]}`,
    );
  return pass(id, "main checkout is clean");
}

async function readJson<T>(
  deps: PreflightDeps,
  path: string,
): Promise<T | undefined | null> {
  if (!(await deps.fs.exists(path))) return undefined;
  try {
    return JSON.parse(await deps.fs.readText(path)) as T;
  } catch {
    return null;
  }
}

export function machineJsonPath(deps: PreflightDeps): string {
  return join(
    deps.env["RACHETARI_HOME"] ?? join(deps.os.homedir(), ".rachetari"),
    "machine.json",
  );
}

/**
 * A machine nobody has measured (`machine.json` is an opt-in of /setup): as many cards as
 * a run ever takes, while the CPU is under the limit. An agent's share of it isn't
 * guessed, since a wrong guess would hold cards. RAM is measured either way.
 */
const UNMEASURED: MachineJson = {
  version: 1,
  slots: 3,
  limitPercent: 80,
  agent: { cpuPercent: 0, ramGb: 3 },
};

/** No card starts under this much free RAM (`.claude/rules/memory-limits.md`). */
export const RAM_FLOOR_GB = 2;
/** Under this much free RAM at most `LOW_RAM_CARDS` run at once (the same rule). */
const LOW_RAM_GB = 4;
const LOW_RAM_CARDS = 2;

/**
 * A slot is free: machine.json's slots minus running agents, and the live CPU and RAM
 * leave room for one more agent. RAM is measured, never assumed: free RAM must cover the
 * most a card has used this run, and never drop under the floor.
 */
export async function checkSlots(
  deps: PreflightDeps,
  usage: RunUsage,
  pathOverride?: string,
): Promise<CheckResult> {
  const id = "slots";
  const path = pathOverride ?? machineJsonPath(deps);
  const measured = await readJson<MachineJson>(deps, path);
  const machine = measured === undefined ? UNMEASURED : measured;
  if (machine === null || typeof machine.slots !== "number")
    return fail(id, `${path} is unreadable`);
  if (machine.version > 1)
    return fail(id, `${path} is in a newer format (${machine.version})`);
  const free = machine.slots - usage.runningAgents;
  if (free < 1)
    return fail(
      id,
      `no free slot: ${usage.runningAgents} running of ${machine.slots}`,
    );
  const cpu = await deps.os.cpuPercent();
  const ram = deps.os.freeRamGb();
  const limit = machine.limitPercent;
  if (cpu + machine.agent.cpuPercent > limit)
    return fail(
      id,
      `CPU ${Math.round(cpu)}% plus one agent (${machine.agent.cpuPercent}%) is over ${limit}%`,
    );
  const need = Math.max(RAM_FLOOR_GB, usage.agentRamGb ?? 0);
  if (ram < need)
    return fail(
      id,
      `free RAM ${ram.toFixed(1)} GB is under ${need.toFixed(1)} GB (${
        usage.agentRamGb === undefined || usage.agentRamGb < RAM_FLOOR_GB
          ? "the floor"
          : "the most one card used this run"
      })`,
    );
  if (ram < LOW_RAM_GB && usage.runningAgents >= LOW_RAM_CARDS)
    return fail(
      id,
      `free RAM ${ram.toFixed(1)} GB is under ${LOW_RAM_GB.toFixed(1)} GB, so at most ${LOW_RAM_CARDS} cards at once`,
    );
  return pass(
    id,
    `${free} of ${machine.slots} slot(s) free; CPU ${Math.round(cpu)}%, RAM ${ram.toFixed(1)} GB free${measured === undefined ? "; this machine isn't measured, so its live CPU and RAM decide" : ""}`,
  );
}

/** Review budget remains in rachetari.json's lines and cards per run. */
export async function checkReviewBudget(
  deps: PreflightDeps,
  rachetariJsonPath: string,
  usage: RunUsage,
): Promise<CheckResult> {
  const id = "review-budget";
  const cfg = await readJson<RachetariJson>(deps, rachetariJsonPath);
  if (cfg === undefined) return fail(id, `${rachetariJsonPath} is missing`);
  if (cfg === null || !cfg.reviewBudget)
    return fail(id, `${rachetariJsonPath} has no reviewBudget`);
  const { linesPerRun, cardsPerRun } = cfg.reviewBudget;
  if (usage.cards >= cardsPerRun)
    return {
      ...fail(id, `card budget used: ${usage.cards} of ${cardsPerRun}`),
      spent: true,
    };
  if (usage.reviewableLines >= linesPerRun)
    return {
      ...fail(
        id,
        `line budget used: ${usage.reviewableLines} of ${linesPerRun}`,
      ),
      spent: true,
    };
  return pass(
    id,
    `${cardsPerRun - usage.cards} card(s) and ${linesPerRun - usage.reviewableLines} line(s) left`,
  );
}

const NO_SKILL = /^(?:none|n\/a|-)$/i;

/**
 * The skill each "Skills" bullet names: its first `code` span, else its first word.
 * "none" names nothing. Pure.
 */
export function skillNames(bullets: readonly string[]): string[] {
  return bullets
    .map((b) => (/`([^`]+)`/.exec(b)?.[1] ?? b.split(/[\s:]+/)[0] ?? "").trim())
    .filter((n) => n !== "" && !NO_SKILL.test(n));
}

/** Where a named skill may live in the repo, as `<repo>/<dir>/<name>/SKILL.md`. */
export const SKILL_DIRS = ["skills", ".claude/skills"] as const;

async function missingSkills(
  deps: PreflightDeps,
  repoPath: string,
  names: readonly string[],
): Promise<string[]> {
  const missing: string[] = [];
  for (const name of names) {
    let found = false;
    for (const dir of SKILL_DIRS)
      if (await deps.fs.exists(join(repoPath, dir, name, "SKILL.md"))) {
        found = true;
        break;
      }
    if (!found) missing.push(name);
  }
  return missing;
}

/** The file a UI card names under "Skills" for its look; not a skill, and at the repo's root. */
const DESIGN_FILE = "DESIGN.md";

/**
 * Whether a DESIGN.md says anything: a line that isn't a heading, the `Status:` line, a
 * comment, a `<placeholder>` or a label with nothing after it. The same rule as `/plan`'s
 * (`designFilled` in kit/setup/templates/skills/plan/plan.mjs). Pure.
 */
export function designFilled(text: string): boolean {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`[^`\n]*`/g, "code")
    .split(/\r?\n/)
    .filter((l) => !/^\s*#|^Status:|<[^<>]+>/.test(l))
    .some((l) => /[a-z0-9]/i.test(l.replace(/^[^:]*:\W*$/, "")));
}

/** Why a UI card has no look to build to, or undefined when DESIGN.md gives one. */
async function lookProblem(
  deps: PreflightDeps,
  repoPath: string,
): Promise<string | undefined> {
  const path = join(repoPath, DESIGN_FILE);
  const problem = !(await deps.fs.exists(path))
    ? "the repo has none"
    : designFilled(await deps.fs.readText(path))
      ? undefined
      : "it isn't filled in";
  return (
    problem &&
    `the card builds to ${DESIGN_FILE}, but ${problem}; /plan helps you pick a look`
  );
}

/**
 * The card is valid, approved, doesn't touch what steers the agents, and every skill it names exists
 * (trial F25: builders told to read skills that weren't there said nothing), and so does
 * the look when it names DESIGN.md. The repo is the folder that holds rachetari.json.
 */
export async function checkCard(
  deps: PreflightDeps,
  rachetariJsonPath: string,
  cardText: string,
  validator: CardValidator = defaultCardValidator,
): Promise<CheckResult> {
  const id = "card";
  const v = validator.validate(cardText);
  if (!v.valid) return fail(id, `card is not valid: ${v.problems.join("; ")}`);
  if (!v.approved) return fail(id, "card is not approved");
  const cfg = await readJson<RachetariJson>(deps, rachetariJsonPath);
  if (!cfg || !cfg.riskPaths)
    return fail(id, `cannot read risk paths from ${rachetariJsonPath}`);
  for (const [group, globs] of Object.entries(cfg.riskPaths)) {
    if (globs.length === 0) continue;
    const isRisk = picomatch(globs, { dot: true });
    // Any other risky file it names is approved with the card and ends as a PR.
    const hit = v.filesInScope.find((f) => isRisk(f) && steersAgents(f));
    if (hit)
      return fail(
        id,
        `"${hit}" steers the agents (risk path group "${group}"); a run never changes it, so build this card in a session`,
      );
  }
  const repoPath = dirname(rachetariJsonPath);
  const names = skillNames(v.skills ?? []);
  const missing = await missingSkills(
    deps,
    repoPath,
    names.filter((n) => n !== DESIGN_FILE),
  );
  if (missing.length > 0)
    return fail(
      id,
      `the card names skills the repo doesn't have: ${missing.join(", ")} (looked in ${SKILL_DIRS.map((d) => `${d}/<name>/SKILL.md`).join(" and ")})`,
    );
  if (names.includes(DESIGN_FILE)) {
    const problem = await lookProblem(deps, repoPath);
    if (problem) return fail(id, problem);
  }
  return pass(id, "card is valid and approved");
}
