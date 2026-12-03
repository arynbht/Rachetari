#!/usr/bin/env node
// Writes or refreshes a repo's rachetari.json for /setup (refit work package 3.1).
// A missing file gets the kit's defaults. On a re-run, a value is replaced only
// when it equals a default some kit generation wrote; a value the owner changed,
// and every key the kit doesn't know, is kept as it is.
// Usage: node rachetari-json.mjs [<repo dir>] [--dry-run]
// Exit: 0 written or unchanged; 1 written, with problems to fix by hand;
//       2 nothing written (unreadable file, or a newer format than this kit).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import {
  BUDGET_LEVELS,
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

function walk(target, defaults, prefix, report) {
  for (const [key, def] of Object.entries(defaults)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!(key in target)) {
      target[key] = clone(def);
      report.added.push(path);
    } else if (!isUnit(path, def)) {
      if (isObject(target[key])) walk(target[key], def, path, report);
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
export function mergeConfig(existing) {
  const report = { added: [], updated: [], kept: [] };
  const config = isObject(existing)
    ? clone(existing)
    : { version: FORMAT_VERSION, kit: KIT_VERSION };
  walk(config, currentDefaults(budgetOf(config)), "", report);
  config.version = FORMAT_VERSION;
  config.kit = KIT_VERSION;
  return { config, report };
}

const positiveInt = (v) => Number.isInteger(v) && v > 0;

/** Values the runner couldn't use. Each problem names its key. */
export function checkConfig(config) {
  const problems = [];
  const want = (ok, path, what) => {
    if (!ok) problems.push(`${path}: ${what}`);
  };
  for (const key of ["linesPerRun", "cardsPerRun", "minutesPerDay"])
    want(positiveInt(get(config, `reviewBudget.${key}`)), `reviewBudget.${key}`, "a whole number above 0");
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
  want(typeof get(config, "ci.policy") === "string", "ci.policy", "a policy name");
  want(typeof get(config, "branches.staging") === "boolean", "branches.staging", "true or false");
  return problems;
}

/** Reads, merges and (unless dryRun) writes `<dir>/rachetari.json`. */
export function run(dir, { dryRun = false } = {}) {
  const file = join(dir, FILE);
  const before = existsSync(file) ? readFileSync(file, "utf8") : undefined;
  let existing;
  try {
    existing = before === undefined ? undefined : JSON.parse(before);
  } catch (error) {
    return { status: "error", lines: [`${FILE} is not valid JSON, left as it is: ${error.message}`] };
  }
  if (before !== undefined && !isObject(existing))
    return { status: "error", lines: [`${FILE} is not a JSON object, left as it is.`] };
  if (typeof existing?.version === "number" && existing.version > FORMAT_VERSION)
    return { status: "error", lines: [`${FILE} is format ${existing.version}; this kit writes ${FORMAT_VERSION}. Left as it is: update the kit.`] };

  const { config, report } = mergeConfig(existing);
  const text = `${JSON.stringify(config, null, 2)}\n`;
  const state = before === undefined ? "written" : text === before ? "unchanged" : "updated";
  if (!dryRun && state !== "unchanged") writeFileSync(file, text);
  const problems = checkConfig(config);
  const list = (label, keys) => (keys.length ? [`${label}: ${keys.join(", ")}`] : []);
  const lines = [
    `${FILE} ${dryRun && state !== "unchanged" ? `would be ${state}` : state} (format ${FORMAT_VERSION}, kit ${KIT_VERSION})`,
    ...(before === undefined ? [] : list("added", report.added)),
    ...list("replaced kit defaults", report.updated),
    ...list("kept yours", report.kept),
    ...list("problems", problems),
  ];
  return { status: problems.length ? "problems" : "ok", lines, config };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith("--")) ?? ".";
  const result = run(resolve(dir), { dryRun: args.includes("--dry-run") });
  for (const line of result.lines) console.log(line);
  process.exitCode = { ok: 0, problems: 1, error: 2 }[result.status];
}
