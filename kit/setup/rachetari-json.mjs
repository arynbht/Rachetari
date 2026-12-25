#!/usr/bin/env node
// Writes or refreshes a repo's rachetari.json for /setup (refit work package 3.1).
// A missing file gets the kit's defaults. On a re-run, a value is replaced only
// when it equals a default some kit generation wrote; a value the owner changed,
// and every key the kit doesn't know, is kept as it is.
// Options that edit the file without hand-editing it (WP 3.12). Each is recorded in the
// file's `userOwned` list, so a re-run keeps it even when it equals a kit default:
//   --add-risk-path <glob>   (repeatable) adds the glob to riskPaths.custom
//   --budget lines=400,cards=3,minutes=45   sets reviewBudget (any of the three)
//   --note <text>            (repeatable) adds a line to `notes`
//   --command tests="npm test"   (repeatable) sets a check command; "off" skips the check
// Usage: node rachetari-json.mjs [<repo dir>] [--dry-run] [options above]
// Exit: 0 written or unchanged; 1 written, with problems to fix by hand;
//       2 nothing written (unreadable file, or a newer format than this kit).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";

import { describeCommands, findCheckCommands } from "./check-commands.mjs";
import { detectEol, withEol } from "./eol.mjs";
import {
  BUDGET_LEVELS,
  BUDGET_OPTION_KEYS,
  COMMAND_NAMES,
  FORBIDDEN_MODES,
  clone,
  EFFORTS,
  FORMAT_VERSION,
  GENERATIONS,
  KIT_VERSION,
  currentDefaults,
} from "./rachetari-defaults.mjs";

export const FILE = "rachetari.json";

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const get = (obj, path) =>
  path.split(".").reduce((o, k) => (isObject(o) ? o[k] : undefined), obj);

// A role's model and effort are one value: re-runs replace or keep them together.
const ROLE = /^models\.roles\.([^.]+)$/;
const isUnit = (path, value) => ROLE.test(path) || !isObject(value);

/** Every value the kit has ever written at this path. */
export function recognised(path) {
  const role = ROLE.exec(path)?.[1];
  if (role)
    return GENERATIONS.flatMap((g) =>
      BUDGET_LEVELS.map((level) => g.roles[level]?.[role]),
    ).filter((v) => v !== undefined);
  return GENERATIONS.map((g) => get(g.values, path)).filter(
    (v) => v !== undefined,
  );
}

const isKitDefault = (path, value) =>
  recognised(path).some((r) => isDeepStrictEqual(r, value));

function walk(target, defaults, prefix, report, owned) {
  for (const [key, def] of Object.entries(defaults)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (key in target && owned.has(path)) {
      report.kept.push(path);
    } else if (!(key in target)) {
      target[key] = clone(def);
      report.added.push(path);
    } else if (!isUnit(path, def)) {
      if (isObject(target[key])) walk(target[key], def, path, report, owned);
      else report.kept.push(path);
    } else if (isDeepStrictEqual(target[key], def)) {
      continue;
    } else if (isKitDefault(path, target[key])) {
      target[key] = clone(def);
      report.updated.push(path);
    } else {
      report.kept.push(path);
    }
  }
}

/** The budget level the roles follow: the owner's, else the current default. */
function budgetOf(config) {
  const budget = get(config, "models.budget");
  const fallback = currentDefaults().models.budget;
  return budget === undefined || isKitDefault("models.budget", budget)
    ? fallback
    : budget;
}

/**
 * Merges the kit's current defaults into an existing config (undefined when the
 * file is missing). Returns the new config and what happened to each key.
 */
export function mergeConfig(existing, { owned = [] } = {}) {
  const report = { added: [], updated: [], kept: [] };
  const config = isObject(existing)
    ? clone(existing)
    : { version: FORMAT_VERSION, kit: KIT_VERSION };
  const keep = new Set([...(Array.isArray(config.userOwned) ? config.userOwned : []), ...owned]);
  walk(config, currentDefaults(budgetOf(config)), "", report, keep);
  config.version = FORMAT_VERSION;
  config.kit = KIT_VERSION;
  return { config, report };
}

/** A command split at spaces; none for "off". */
const argvOf = (text) => (text.trim() === "off" ? [] : text.trim().split(/\s+/).filter(Boolean));

/**
 * Parses the option values into edits, or says what is wrong. `budget` is
 * "lines=400,cards=3,minutes=45"; `screenshots` is a command or "off"; the rest are lists,
 * `commands` of `<check>=<command>`.
 */
export function parseOptions({ riskPaths = [], budget, notes = [], screenshots, commands = [] } = {}) {
  const edits = { riskPaths, notes, budget: {}, commands: {}, problems: [] };
  for (const part of commands) {
    const [, name, text] = /^(\w+)=(.*)$/.exec(part.trim()) ?? [];
    if (!COMMAND_NAMES.includes(name) || !text.trim())
      edits.problems.push(`--command ${part}: use lint=, typecheck= or tests= with a command, or "off"`);
    else edits.commands[name] = argvOf(text);
  }
  for (const part of budget ? budget.split(",") : []) {
    const [name, raw] = part.split("=").map((x) => x.trim());
    const key = BUDGET_OPTION_KEYS[name];
    if (!key || !/^[1-9][0-9]*$/.test(raw ?? ""))
      edits.problems.push(`--budget ${part}: use lines=, cards= or minutes= with a whole number above 0`);
    else edits.budget[key] = Number(raw);
  }
  for (const g of riskPaths) if (!g.trim()) edits.problems.push("--add-risk-path: an empty glob");
  for (const n of notes) if (!n.trim()) edits.problems.push("--note: empty text");
  if (screenshots !== undefined) {
    edits.screenshots = argvOf(screenshots);
    if (!screenshots.trim()) edits.problems.push('--screenshots: a command, such as "npm run shots", or "off"');
  }
  return edits;
}

/** Applies parsed edits to a config object (in place); returns the paths it set, for `userOwned`. */
export function applyEdits(config, edits) {
  const set = [];
  for (const [key, value] of Object.entries(edits.budget)) {
    if (!isObject(config.reviewBudget)) config.reviewBudget = {};
    config.reviewBudget[key] = value;
    set.push(`reviewBudget.${key}`);
  }
  const addAll = (list, items) => [...list, ...items.filter((i) => !list.includes(i))];
  if (edits.riskPaths.length) {
    if (!isObject(config.riskPaths)) config.riskPaths = {};
    const old = Array.isArray(config.riskPaths.custom) ? config.riskPaths.custom : [];
    config.riskPaths.custom = addAll(old, edits.riskPaths);
    set.push("riskPaths.custom");
  }
  if (edits.notes.length) {
    config.notes = addAll(Array.isArray(config.notes) ? config.notes : [], edits.notes);
    set.push("notes");
  }
  const commands = { ...edits.commands, ...(edits.screenshots ? { screenshots: edits.screenshots } : {}) };
  for (const [name, argv] of Object.entries(commands)) {
    if (!isObject(config.commands)) config.commands = {};
    config.commands[name] = argv;
    set.push(`commands.${name}`);
  }
  return set;
}

const positiveInt = (v) => Number.isInteger(v) && v > 0;
const isArgv = (v) => Array.isArray(v) && v.every((a) => typeof a === "string");

// Same rule as the runner's ENV_NAME (packages/runner/src/preflight/agent-env.ts).
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// Billed per token; never passed through agentEnv (agent-env.ts AGENT_ENV_API_KEY).
const API_KEY_NAMES = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL"];
// Same rule as `rachetari run` (packages/cli/src/commands/run.ts isBranchName).
const isBranchName = (v) =>
  typeof v === "string" && /^[A-Za-z0-9._/-]+$/.test(v) && !v.startsWith("-") && !v.includes("..");

/**
 * The runner's full-stack settings (all optional):
 *   integration      the branch low cards merge into locally (default "develop"; "main" when
 *                    trunk-based). Any other `--base` is accepted and every card opens a PR.
 *   agentEnv.pass    names of variables passed from the runner's environment to agents and
 *                    checks, such as DATABASE_URL_TEST. Exact names only, no wildcards. Only
 *                    test-scoped values belong here: every agent can read them. `.env` files
 *                    stay unreadable to agents.
 *   commands.setup   argv lists run in order in the card worktree before lint, e.g.
 *                    [["docker","compose","up","-d"],["pnpm","db:migrate:test"]]. They run
 *                    before every check pass, so each must be safe to repeat.
 *   commands.e2e     one argv run after tests, when the other checks passed; absent: not run.
 *   commands.screenshots  one argv that saves pictures of a finished card; absent: not run.
 */
function checkFullStack(config, want) {
  const integration = get(config, "integration");
  want(integration === undefined || isBranchName(integration), "integration", 'a branch name, such as "develop" or "main"');
  const agentEnv = get(config, "agentEnv");
  if (agentEnv !== undefined) {
    const pass = isObject(agentEnv) ? agentEnv.pass : undefined;
    want(Array.isArray(pass), "agentEnv.pass", "a list of environment variable names");
    for (const name of Array.isArray(pass) ? pass : []) {
      want(typeof name === "string" && ENV_NAME.test(name), `agentEnv.pass ${JSON.stringify(name)}`, "a variable name (letters, digits and _; no wildcards)");
      want(!API_KEY_NAMES.includes(String(name).toUpperCase()), `agentEnv.pass ${name}`, "never an Anthropic API-key variable");
    }
  }
  const setup = get(config, "commands.setup");
  want(setup === undefined || (Array.isArray(setup) && setup.every((s) => isArgv(s) && s.length > 0)), "commands.setup", "a list of argv lists, run in order");
  const e2e = get(config, "commands.e2e");
  want(e2e === undefined || isArgv(e2e), "commands.e2e", "a list of strings (empty means skipped)");
  const shots = get(config, "commands.screenshots");
  want(shots === undefined || isArgv(shots), "commands.screenshots", "a list of strings (empty means off)");
}

/** The optional one-of-a-few choices (refit 4.15, 4.18): absent, or a known value. */
const CHOICES = [
  ["deliver", ["merge", "pr"]],
  ["review", ["end", "per-card"]],
];
function checkChoices(config, want) {
  for (const [key, allowed] of CHOICES) {
    const v = get(config, key);
    want(v === undefined || allowed.includes(v), key, allowed.map((a) => `"${a}"`).join(" or "));
  }
}

/** `budget.cardUsd` (refit 4.19): absent, or dollars above 0. */
function checkCardBudget(config, want) {
  const usd = get(config, "budget.cardUsd");
  want(usd === undefined || (typeof usd === "number" && usd > 0), "budget.cardUsd", "a dollar amount above 0");
}

/** Values the runner couldn't use. Each problem names its key. */
export function checkConfig(config) {
  const problems = [];
  const want = (ok, path, what) => {
    if (!ok) problems.push(`${path}: ${what}`);
  };
  for (const key of ["linesPerRun", "cardsPerRun", "minutesPerDay"])
    want(positiveInt(get(config, `reviewBudget.${key}`)), `reviewBudget.${key}`, "a whole number above 0");
  checkCardBudget(config, want);
  const risk = get(config, "riskPaths");
  want(isObject(risk), "riskPaths", "an object of glob lists");
  for (const [name, globs] of Object.entries(isObject(risk) ? risk : {}))
    want(Array.isArray(globs) && globs.every((g) => typeof g === "string"), `riskPaths.${name}`, "a list of globs");
  want(BUDGET_LEVELS.includes(get(config, "models.budget")), "models.budget", BUDGET_LEVELS.join(", "));
  const roles = get(config, "models.roles");
  for (const [name, role] of Object.entries(isObject(roles) ? roles : {})) {
    want(typeof role?.model === "string" && role.model !== "", `models.roles.${name}.model`, "a model name");
    want(EFFORTS.includes(role?.effort), `models.roles.${name}.effort`, EFFORTS.join(", "));
  }
  const mode = get(config, "agentPermissions.mode");
  want(typeof mode === "string" && !FORBIDDEN_MODES.includes(mode), "agentPermissions.mode", "a permission mode that checks (not a bypass mode)");
  for (const role of ["builder", "reviewer"])
    for (const list of ["allowedTools", "disallowedTools"]) {
      const v = get(config, `agentPermissions.${role}.${list}`);
      want(v === undefined || (Array.isArray(v) && v.every((t) => typeof t === "string")), `agentPermissions.${role}.${list}`, "a list of tool rules");
    }
  const cmds = get(config, "commands");
  want(isObject(cmds), "commands", "an object of argv lists");
  for (const [name, argv] of Object.entries(isObject(cmds) ? cmds : {}))
    if (!["setup", "e2e", "screenshots"].includes(name))
      want(
        COMMAND_NAMES.includes(name) && isArgv(argv),
        `commands.${name}`,
        `one of ${COMMAND_NAMES.join(", ")}, setup, e2e or screenshots, as a list of strings (empty means skipped)`,
      );
  checkChoices(config, want);
  checkFullStack(config, want);
  want(typeof get(config, "ci.policy") === "string", "ci.policy", "a policy name");
  want(typeof get(config, "branches.staging") === "boolean", "branches.staging", "true or false");
  return problems;
}

/** The existing config (or a fresh one) with the option edits in, and their paths in `userOwned`. */
function withEdits(existing, edits) {
  const base = isObject(existing) ? clone(existing) : { version: FORMAT_VERSION, kit: KIT_VERSION };
  const owned = applyEdits(base, edits);
  if (owned.length) {
    const old = Array.isArray(base.userOwned) ? base.userOwned : [];
    base.userOwned = [...old, ...owned.filter((p) => !old.includes(p))];
  }
  return base;
}

const noCommands = (config) =>
  isObject(config.commands) && !COMMAND_NAMES.some((name) => name in config.commands);

/** Fills in the check commands when the file names none of them; true when it did. */
function fillCommands(dir, config) {
  if (!noCommands(config)) return false;
  const found = findCheckCommands(dir);
  Object.assign(config.commands, found);
  return found !== undefined;
}

/** The file's text and parsed object (both undefined when missing), or an `error` line. */
function readExisting(file) {
  const before = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  let existing;
  try {
    existing = before === undefined ? undefined : JSON.parse(before);
  } catch (error) {
    return { error: `${FILE} is not valid JSON, left as it is: ${error.message}` };
  }
  if (before !== undefined && !isObject(existing)) return { error: `${FILE} is not a JSON object, left as it is.` };
  if (typeof existing?.version === "number" && existing.version > FORMAT_VERSION)
    return { error: `${FILE} is format ${existing.version}; this kit writes ${FORMAT_VERSION}. Left as it is: update the kit.` };
  return { before, existing };
}

/** Reads, merges and (unless dryRun) writes `<dir>/rachetari.json`. */
export function run(dir, { dryRun = false, options } = {}) {
  const edits = parseOptions(options);
  if (edits.problems.length) return { status: "error", lines: edits.problems };
  const file = join(dir, FILE);
  const { before, existing, error } = readExisting(file);
  if (error) return { status: "error", lines: [error] };

  const { config, report } = mergeConfig(withEdits(existing, edits));
  const filled = fillCommands(dir, config);
  // A file the repo keeps with CRLF stays CRLF; a new one follows the repo's convention.
  const eol = before === undefined ? detectEol(dir) : before.includes("\r\n") ? "crlf" : "lf";
  const text = withEol(`${JSON.stringify(config, null, 2)}\n`, eol);
  const state = before === undefined ? "written" : text === before ? "unchanged" : "updated";
  if (!dryRun && state !== "unchanged") writeFileSync(file, text);
  const problems = checkConfig(config);
  const list = (label, keys) => (keys.length ? [`${label}: ${keys.join(", ")}`] : []);
  const lines = [
    `${FILE} ${dryRun && state !== "unchanged" ? `would be ${state}` : state} (format ${FORMAT_VERSION}, kit ${KIT_VERSION})`,
    ...(before === undefined ? [] : list("added", report.added)),
    ...list("replaced kit defaults", report.updated),
    ...list("kept yours", report.kept),
    ...(filled || !noCommands(config)
      ? describeCommands(config.commands)
      : ["checks: none found; set each with --command"]),
    ...list("problems", problems),
  ];
  return { status: problems.length ? "problems" : "ok", lines, config };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        "dry-run": { type: "boolean", default: false },
        "add-risk-path": { type: "string", multiple: true },
        budget: { type: "string" },
        note: { type: "string", multiple: true },
        screenshots: { type: "string" },
        command: { type: "string", multiple: true },
      },
    });
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  const { values, positionals } = parsed;
  const result = run(resolve(positionals[0] ?? "."), {
    dryRun: values["dry-run"],
    options: { riskPaths: values["add-risk-path"], budget: values.budget, notes: values.note, screenshots: values.screenshots, commands: values.command },
  });
  for (const line of result.lines) console.log(line);
  process.exitCode = { ok: 0, problems: 1, error: 2 }[result.status];
}
