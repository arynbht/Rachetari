import { join, resolve } from "node:path";

import { parseCard, validateCard } from "@arynbht/rachetari-card";
import {
  agentEnvProblems,
  mergedOnBase,
  cardPackageValidator,
  type CardRunInput,
  type GitRunner,
  type LoopCard,
  mayRepush,
  type LoopDeps,
  type LinkFs,
  type LoopInput,
  type PreflightDeps,
  type PreflightInput,
  type PreflightReport,
  type PrOpener,
  type ProcessRunner,
  type ProcessTable,
  permissionArgs,
  resolvePermissions,
  resume,
  type RunEvent,
  runLoop,
  runPreflight,
  type RunState,
  type RunSummary,
  type StateStore,
} from "@arynbht/rachetari-runner";
import type { Notifier } from "./notify.js";
import { type CleanEnv, sweepMergedCards } from "./clean.js";
import { missingRoles, roleFileProblems } from "./role-files.js";
import { takeOver } from "./take-over.js";
import {
  answerLines,
  nothingToRun,
  readSavedRun,
  type SavedRun,
} from "./run-answers.js";
import {
  cardBudget,
  checkScreenshots,
  chosenRoles,
  isBranchName,
  oneOf,
} from "./run-config.js";

export interface RunFlags {
  resume?: boolean;
  /** The fast lane's one card (`rachetari fast`), instead of the cards in cards/. */
  fastCard?: LoopCard;
  /** Comma-separated card ids, run in that order. */
  cards?: string;
  maxCards?: string;
  maxMinutes?: string;
  /** Actually run. Without it, print the plan. */
  go?: boolean;
  /**
   * The branch cards are built on. Default: rachetari.json `integration` (default
   * `develop`). Any other existing branch (main, staging, hotfix/x) is accepted, and then
   * every card on it is delivered as a PR.
   */
  base?: string;
  json?: boolean;
}

/** Every effect `rachetari run` has, so tests use fakes. `createRealRunEnv` builds the real set. */
export interface RunEnv {
  fs: PreflightDeps["fs"] &
    Partial<Pick<LinkFs, "symlink" | "isLink" | "unlink" | "appendText">> & {
      /** File names (not paths) in a folder; empty when it does not exist. */
      listDir(path: string): Promise<string[]>;
      /** Writes a whole file, creating its folder (the fast lane's card). */
      writeText?(path: string, text: string): Promise<void>;
    };
  git: GitRunner;
  proc: ProcessRunner;
  prs: PrOpener;
  store: StateStore;
  os: PreflightDeps["os"];
  env: Readonly<Record<string, string | undefined>>;
  now(): number;
  platform: string;
  out(text: string): void;
  err(text: string): void;
  /** Finds and stops what a card left running; without it, no sweep. */
  procs?: ProcessTable;
  /** Tells the owner when a card holds or asks, and when the run ends (refit 4.20). */
  notifier?: Pick<Notifier, "event" | "flush">;
  /** Every pull request of the repo, for the sweep of merged cards; without it, no sweep. */
  listPulls?: CleanEnv["listPulls"];
  /** Test seams, passed through to the loop. */
  seams?: Pick<
    LoopDeps,
    "runCardFn" | "buildCardFn" | "attachCardFn" | "preflightFn"
  >;
}

const MIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const OK_STOPS = new Set(["complete", "card-cap", "time-cap", "review-budget"]);
/**
 * Preflight failures that are the same for every card: nothing could run. Anything else
 * (a refused card, a dirty checkout, low RAM) is the loop's to hold or recover per card.
 */
const RUN_LEVEL = new Set(["drive", "review-budget"]);

interface Plan {
  repoPath: string;
  base: string;
  /** rachetari.json `integration`: the only branch low cards merge into locally. */
  integration: string;
  resume: boolean;
  cards: LoopCard[];
  skipped: Array<{ file: string; reason: string }>;
  /** A resume's cards held on a builder's question: answered since, or still waiting. */
  answered: SavedRun["answered"];
  /** A resume's cards held before they started, tried again. */
  again: SavedRun["again"];
  waiting: SavedRun["waiting"];
  preflight: Array<{ cardId: string; report: PreflightReport }>;
  permissions: Record<"builder" | "reviewer", string[]>;
  /** Roles without their current file, and the fix; empty when all is well. */
  roleFiles: string[];
  limits: { maxCards?: number; maxMinutes?: number };
  /** How cards are judged and delivered (rachetari.json `review`, `deliver`). */
  mode: { review: "end" | "per-card"; deliver: "merge" | "pr" };
}

const usageLine = (msg: string): string => `rachetari run: ${msg}\n`;

function positive(name: string, v: string | undefined): number | undefined {
  if (v === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(v))
    throw new Error(`${name} takes a whole number > 0, not "${v}"`);
  return Number(v);
}

async function loadConfig(
  env: RunEnv,
  path: string,
): Promise<CardRunInput["config"]> {
  let raw: unknown;
  try {
    raw = JSON.parse(await env.fs.readText(path));
  } catch (e) {
    throw new Error(`cannot read ${path}: ${(e as Error).message}`);
  }
  const j = raw as Record<string, unknown> | null;
  if (
    !j ||
    typeof j !== "object" ||
    typeof j.riskPaths !== "object" ||
    !j.riskPaths
  )
    throw new Error(`${path} has no riskPaths`);
  const models = j.models as { roles?: Record<string, unknown> } | undefined;
  const integration = j.integration;
  if (integration !== undefined && !isBranchName(integration))
    throw new Error(
      `${path}: integration must be a branch name, such as "develop" or "main"`,
    );
  const envProblems = agentEnvProblems(j.agentEnv);
  if (envProblems.length > 0)
    throw new Error(`${path}: ${envProblems.join("; ")}`);
  return {
    riskPaths: j.riskPaths as Record<string, string[]>,
    ...(typeof integration === "string" ? { integration } : {}),
    ...(j.agentEnv !== undefined
      ? { agentEnv: { pass: (j.agentEnv as { pass: string[] }).pass } }
      : {}),
    ...(models && typeof models === "object" && models.roles
      ? { models: { roles: chosenRoles(models.roles, j.userOwned) as never } }
      : {}),
    ...cardBudget(path, j.budget),
    ...(j.commands && typeof j.commands === "object"
      ? { commands: checkScreenshots(path, j.commands) as never }
      : {}),
    ...(j.agentPermissions && typeof j.agentPermissions === "object"
      ? { agentPermissions: j.agentPermissions as never }
      : {}),
    ...oneOf(path, j, "deliver", ["merge", "pr"] as const),
    ...oneOf(path, j, "review", ["end", "per-card"] as const),
  };
}

/** The cards in `cards/` (not the template, not `done/`), with what the card package says. */
async function discover(
  env: RunEnv,
  repo: string,
): Promise<{
  all: Array<{
    file: string;
    card: LoopCard;
    ok: boolean;
    approved: boolean;
    problem?: string;
  }>;
}> {
  const names = (await env.fs.listDir(join(repo, "cards")))
    .filter((n) => n.endsWith(".md") && n.toUpperCase() !== "TEMPLATE.MD")
    .sort();
  const all = [];
  for (const file of names) {
    const text = await env.fs.readText(join(repo, "cards", file));
    const r = validateCard(parseCard(text));
    const cardId = r.card.id ?? file.replace(/\.md$/, "");
    all.push({
      file,
      ok: r.ok && MIN_ID.test(cardId),
      approved: r.approved,
      ...(r.ok ? {} : { problem: r.errors[0]?.message ?? "invalid" }),
      card: {
        cardId,
        cardPath: `cards/${file}`,
        cardText: text,
        filesInScope: r.card.filesInScope.map((f) => f.replaceAll("\\", "/")),
        ...(r.card.dependsOn.length ? { dependsOn: r.card.dependsOn } : {}),
        gate: r.card.risk === "low" ? ("low" as const) : ("needs-you" as const),
      },
    });
  }
  return { all };
}

function renderPlan(p: Plan, go: boolean, failed: boolean): string {
  const l: string[] = [
    go
      ? "rachetari run --go"
      : "rachetari run: dry run, nothing will run (add --go to run)",
    `repo: ${p.repoPath}`,
    `base: ${p.base}${p.resume ? " (resuming .rachetari/run.json)" : ""}`,
    `limits: ${p.limits.maxCards ?? "none"} card(s), ${p.limits.maxMinutes ?? "none"} minute(s)`,
    `review: ${p.mode.review === "end" ? "at the end (build and pre-check every card first)" : "per card"}; low cards: ${p.mode.deliver === "pr" ? "open a PR" : "merge into the base"}${p.base !== p.integration ? ` (${p.base} is not the integration branch ${p.integration}, so every card opens a PR)` : mayRepush(p.base, p.integration) ? "" : ` (${p.base} is a release branch, so every card opens a PR)`}`,
    `cards (${p.cards.length}):`,
    ...p.cards.map(
      (c) =>
        `  ${c.cardId}  ${c.gate}  ${c.cardPath}  [${c.filesInScope.join(", ")}]${c.dependsOn?.length ? `  after ${c.dependsOn.join(", ")}` : ""}`,
    ),
  ];
  if (p.skipped.length)
    l.push("skipped:", ...p.skipped.map((s) => `  ${s.file}: ${s.reason}`));
  l.push(...answerLines(p));
  l.push("preflight:");
  for (const { cardId, report } of p.preflight)
    for (const r of report.results)
      l.push(`  ${cardId}  ${r.status.padEnd(4)}  ${r.id}: ${r.reason}`);
  l.push("agent permission flags:");
  for (const role of ["builder", "reviewer"] as const)
    l.push(`  ${role}: ${p.permissions[role].join(" ")}`);
  if (p.roleFiles.length)
    l.push("role files:", ...p.roleFiles.map((x) => `  ${x}`));
  if (failed) l.push("preflight failed: refusing to run.");
  else if (p.preflight.some((x) => !x.report.ok))
    l.push(
      "preflight: the cards marked fail are held or recovered by the run, one by one.",
    );
  return `${l.join("\n")}\n`;
}

export function eventLine(e: RunEvent): string {
  switch (e.type) {
    case "card-started":
      return `${e.cardId}: started`;
    case "agent-started":
      return `${e.cardId}: ${e.role} started`;
    case "agent-finished":
      return `${e.cardId}: ${e.role} ${e.kind} ($${e.costUsd.toFixed(2)})`;
    case "check-finished":
      return `${e.cardId}: checks ${e.ok ? "pass" : `fail (${e.failed.join(", ")})`}${e.skipped ? ` [skipped: ${e.skipped.join(", ")}]` : ""}`;
    case "verdict":
      return `${e.cardId}: review ${e.approved ? "approved" : `blocked (${e.blocking})`}`;
    case "merged":
      return `${e.cardId}: merged ${e.sha}`;
    case "pr-opened":
      return `${e.cardId}: PR ${e.url}`;
    case "held":
      return `${e.cardId}: HELD ${e.reason}: ${e.detail.split("\n")[0]}`;
    case "question":
      return `${e.cardId}: needs you: ${e.detail.split("\n")[0]}`;
    case "cleanup":
      return `${e.cardId}: cleanup ${e.status}`;
    case "note":
      return `${e.cardId}: note: ${e.detail}`;
    case "usage-warning":
      return `${e.cardId}: usage limit: ${e.detail}`;
    case "run-stopped":
      return `run stopped: ${e.reason}`;
  }
}

/** A refusal or bad input: the message goes to stderr, the code is the exit code. */
class Refusal extends Error {
  constructor(
    message: string,
    readonly code = 1,
  ) {
    super(message);
  }
}

/** The limits, and a `--base` that is at least a branch name. */
function checkFlags(flags: RunFlags): { limits: Plan["limits"] } {
  if (flags.base !== undefined && !isBranchName(flags.base))
    throw new Refusal(`refusing base "${flags.base}": not a branch name`);
  try {
    const maxCards = positive("--max-cards", flags.maxCards);
    const maxMinutes = positive("--max-minutes", flags.maxMinutes);
    return {
      limits: {
        ...(maxCards ? { maxCards } : {}),
        ...(maxMinutes ? { maxMinutes } : {}),
      },
    };
  } catch (e) {
    throw new Refusal((e as Error).message);
  }
}

/**
 * The base: `--base`, else the integration branch. It must be a local branch. Only the
 * integration branch takes local merges; on any other base every card opens a PR, and
 * nothing is merged into or pushed to that base.
 */
async function resolveBase(
  env: RunEnv,
  repo: string,
  flags: RunFlags,
  integration: string,
): Promise<string> {
  const base = flags.base ?? integration;
  const r = await env.git.run(
    ["rev-parse", "--verify", "--quiet", `refs/heads/${base}`],
    repo,
  );
  if (r.code !== 0)
    throw new Refusal(
      `refusing base "${base}": there is no local branch ${base} (fetch it and create it first)`,
    );
  return base;
}

/** The explicit `--cards` ids, in order. */
function pickNamed(
  all: Awaited<ReturnType<typeof discover>>["all"],
  list: string,
): LoopCard[] {
  const out: LoopCard[] = [];
  for (const id of list.split(",").map((s) => s.trim())) {
    if (!id) continue;
    const hit = all.find((c) => c.card.cardId === id);
    if (!hit) throw new Refusal(`--cards: no card "${id}" in cards/`);
    if (!hit.ok)
      throw new Refusal(
        `--cards: ${id} is not valid: ${hit.problem ?? "bad id"}`,
      );
    out.push(hit.card);
  }
  return out;
}

/** The cards to run: the saved run's unfinished ones, `--cards`, or every approved card. */
async function selectCards(
  env: RunEnv,
  flags: RunFlags,
  repo: string,
  { state: saved, waiting }: SavedRun,
  base: string,
): Promise<{ cards: LoopCard[]; skipped: Plan["skipped"] }> {
  const skipped: Plan["skipped"] = [];
  let cards: LoopCard[] = [];
  if (flags.resume) {
    if (!saved)
      throw new Refusal("--resume: no usable .rachetari/run.json to resume");
    cards = saved.cards.filter((c) => c.status !== "done").map((c) => c.card);
  } else {
    if (flags.go && saved?.status === "running")
      throw new Refusal(
        ".rachetari/run.json says a run is still going or crashed: use --resume (or delete the file)",
      );
    const { all } = flags.fastCard ? { all: [] } : await discover(env, repo);
    if (flags.fastCard) cards = [flags.fastCard];
    else if (flags.cards) cards = pickNamed(all, flags.cards);
    else
      for (const c of all) {
        if (!c.ok)
          skipped.push({
            file: c.file,
            reason: `not valid: ${c.problem ?? "bad id"}`,
          });
        else if (!c.approved)
          skipped.push({
            file: c.file,
            reason: "not approved (Status is not ready)",
          });
        else if (await mergedOnBase(env.git, repo, base, c.card.cardId))
          skipped.push({ file: c.file, reason: `already merged into ${base}` });
        else cards.push(c.card);
      }
  }
  if (cards.length === 0) throw new Refusal(nothingToRun(waiting));
  return { cards, skipped };
}

function summaryText(summary: RunSummary, json: boolean | undefined): string {
  const detail = summary.state.stopDetail;
  if (json)
    return `${JSON.stringify({ stopReason: summary.stopReason, stopDetail: detail, costUsd: summary.costUsd, usage: summary.usage, cards: summary.cards }, null, 2)}\n`;
  return `${[
    `run ${summary.stopReason}${detail ? `: ${detail}` : ""}`,
    `cost $${summary.costUsd.toFixed(2)}; ${summary.usage.cards} card(s), ${summary.usage.reviewableLines} line(s)`,
    ...summary.cards.map((c) => `  ${c.cardId}: ${c.outcome.kind}`),
    "report: .rachetari/run-report.md",
    "questions: .rachetari/questions.md",
  ].join("\n")}\n`;
}

/** The loop itself, with the real (or faked) dependency set. */
async function execute(
  env: RunEnv,
  flags: RunFlags,
  loop: {
    input: LoopInput;
    preflightDeps: PreflightDeps;
    resumeState: RunState | undefined;
  },
): Promise<number> {
  const over = await takeOver(env, loop.input.repoPath);
  if (!over.ok) throw new Refusal(over.reason);
  const { tracked } = over;
  const deps: LoopDeps = {
    pipeline: {
      git: env.git,
      proc: tracked.record(env.proc),
      fs: env.fs,
      now: env.now,
      prs: env.prs,
      env: env.env,
    },
    preflight: loop.preflightDeps,
    store: env.store,
    ...(env.procs ? { procs: env.procs } : {}),
    emit: (e) => {
      if (!flags.json) env.err(`· ${eventLine(e)}\n`);
      env.notifier?.event(e);
    },
    ...env.seams,
  };
  await sweepMergedCards(env, loop.input);
  let summary: RunSummary;
  try {
    summary = loop.resumeState
      ? await resume(deps, loop.input, loop.resumeState)
      : await runLoop(deps, loop.input);
  } catch (e) {
    throw new Refusal(
      `run crashed: ${(e as Error).message}; state is in .rachetari/run.json, use --resume`,
      2,
    );
  }
  await tracked.end();
  await env.notifier?.flush();
  env.out(summaryText(summary, flags.json));
  return OK_STOPS.has(summary.stopReason) ? 0 : 2;
}

/**
 * Cards live at `cards/<id>.md` on develop (the builder reads them from its worktree).
 * `rachetari run [--resume] [--cards a,b] [--max-cards n] [--max-minutes n] [--go]`.
 * Builds the loop's real dependency set (see `createRealRunEnv`), prints the plan, and
 * with `--go` runs it. Dry run unless `--go`. Refuses when preflight fails, when the base
 * is not a local branch, and when a bypass permission mode is configured. Low cards merge
 * locally only into the integration branch (rachetari.json `integration`, default
 * `develop`); on any other base (main, staging, hotfix/x) every card opens a PR. The
 * runner has no command that merges or readies a PR.
 * Exit: 0 done or a clean stop, 1 refused or bad input, 2 stopped and needs you.
 */
export async function runRun(
  path: string,
  flags: RunFlags,
  env: RunEnv,
): Promise<number> {
  const repo = resolve(path);
  try {
    const { limits } = checkFlags(flags);
    const rachetariJsonPath = join(repo, "rachetari.json");
    let config: CardRunInput["config"];
    let permissions: Plan["permissions"];
    try {
      config = await loadConfig(env, rachetariJsonPath);
      const flagsFor = (role: "builder" | "reviewer"): string[] =>
        permissionArgs(resolvePermissions(role, config.agentPermissions));
      permissions = {
        builder: flagsFor("builder"),
        reviewer: flagsFor("reviewer"),
      };
    } catch (e) {
      throw new Refusal((e as Error).message);
    }
    const integration = config.integration ?? "develop";
    const base = await resolveBase(env, repo, flags, integration);
    const saved = await readSavedRun(env.store, repo, !!flags.resume);
    const { cards, skipped } = await selectCards(env, flags, repo, saved, base);

    const preflightDeps: PreflightDeps = {
      fs: { exists: env.fs.exists, readText: env.fs.readText },
      git: env.git,
      os: env.os,
      env: env.env,
    };
    const preflight =
      env.seams?.preflightFn ??
      ((i: PreflightInput): Promise<PreflightReport> =>
        runPreflight(preflightDeps, i));
    const results: Plan["preflight"] = [];
    for (const c of cards)
      results.push({
        cardId: c.cardId,
        report: await preflight({
          repoPath: repo,
          rachetariJsonPath,
          cardText: c.cardText,
          usage: { runningAgents: 0, reviewableLines: 0, cards: 0 },
          validator: cardPackageValidator,
        }),
      });
    const failed = results.some((r) =>
      r.report.results.some((x) => x.status === "fail" && RUN_LEVEL.has(x.id)),
    );
    const plan: Plan = {
      repoPath: repo,
      base,
      integration,
      resume: !!flags.resume,
      cards,
      skipped,
      answered: saved.answered,
      again: saved.again,
      waiting: saved.waiting,
      preflight: results,
      permissions,
      roleFiles: await roleFileProblems(env.fs, repo),
      limits,
      mode: {
        review: config.review ?? "end",
        deliver: base === integration ? (config.deliver ?? "merge") : "pr",
      },
    };
    env.out(
      flags.json
        ? `${JSON.stringify({ go: !!flags.go, refused: failed, ...plan }, null, 2)}\n`
        : renderPlan(plan, !!flags.go, failed),
    );
    if (failed) return 1;
    if (!flags.go) return 0;
    const noRole = await missingRoles(env.fs, repo);
    if (noRole.length > 0)
      throw new Refusal(`no role file for the ${noRole.join(" and ")}`);
    return await execute(env, flags, {
      preflightDeps,
      resumeState: flags.resume ? saved.state : undefined,
      input: {
        repoPath: repo,
        rachetariJsonPath,
        cards,
        config,
        base,
        platform: env.platform,
        validator: cardPackageValidator,
        ...(Object.keys(limits).length ? { limits } : {}),
      },
    });
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    env.err(usageLine(e.message));
    return e.code;
  }
}
