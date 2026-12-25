// Finds the commands the runner checks a card with (rachetari.json `commands`), from the
// repo's package.json. The runner's own defaults are pnpm scripts and vitest, so a repo
// on npm, or without a lint script, would have every card held.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LOCKFILES = [
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
];
const TYPECHECK_SCRIPTS = ["typecheck", "type-check", "check-types", "tsc"];
/** What `npm init` writes when there are no tests. */
const NO_TESTS = /no test specified/;

function packageManager(dir, pkg) {
  const named = /^(npm|pnpm|yarn|bun)@/.exec(pkg.packageManager ?? "")?.[1];
  return named ?? LOCKFILES.find(([file]) => existsSync(join(dir, file)))?.[1] ?? "npm";
}

/**
 * `{ lint, typecheck, tests }` as argv lists, `[]` for a check the repo doesn't have, and
 * without the ones the runner's default already covers. Undefined when package.json is
 * missing or can't be read: another stack, whose commands `--command` sets.
 */
export function findCheckCommands(dir) {
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  } catch {
    return undefined;
  }
  const scripts = pkg?.scripts ?? {};
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies };
  const pm = packageManager(dir, pkg ?? {});
  const script = (name) => (scripts[name] ? [pm, "run", name] : undefined);

  const commands = {};
  if (pm !== "pnpm" || !scripts.lint) commands.lint = script("lint") ?? [];
  if (pm !== "pnpm" || !scripts.typecheck) {
    const named = TYPECHECK_SCRIPTS.find((name) => scripts[name]);
    const tsc = deps.typescript && existsSync(join(dir, "tsconfig.json"));
    commands.typecheck = named ? script(named) : tsc ? ["npx", "tsc", "--noEmit"] : [];
  }
  if (pm !== "pnpm" || !deps.vitest)
    commands.tests = NO_TESTS.test(scripts.test ?? "") ? [] : (script("test") ?? []);
  return commands;
}

/** One line per check for /setup's report. */
export function describeCommands(commands) {
  const defaults = { lint: "pnpm lint", typecheck: "pnpm typecheck", tests: "pnpm vitest run --changed" };
  return Object.entries(defaults).map(([id, fallback]) => {
    const argv = commands?.[id];
    return `check ${id}: ${argv === undefined ? fallback : argv.length ? argv.join(" ") : "none found, skipped"}`;
  });
}
