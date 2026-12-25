import { join } from "node:path";

interface Manifest {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/**
 * Why no card could pass its checks, or null. The runner's default checks are pnpm's
 * `lint` and `typecheck` scripts and vitest. A repo without them would have every card
 * built, paid for and then held, so the run is refused before it starts.
 */
export async function missingChecks(
  fs: { readText(path: string): Promise<string> },
  repo: string,
  commands: object | undefined,
): Promise<string | null> {
  let pkg: Manifest | null;
  try {
    pkg = JSON.parse(await fs.readText(join(repo, "package.json"))) as Manifest;
  } catch {
    pkg = null;
  }
  const has = {
    lint: pkg?.scripts?.lint,
    typecheck: pkg?.scripts?.typecheck,
    tests: pkg?.devDependencies?.vitest ?? pkg?.dependencies?.vitest,
  };
  const missing = Object.entries(has)
    .filter(([id, found]) => !found && !(id in (commands ?? {})))
    .map(([id]) => id);
  if (missing.length === 0) return null;
  const s = missing.length === 1 ? "" : "s";
  return `rachetari.json sets no command for the ${missing.join(", ")} check${s}, and the default${s} (pnpm and vitest) can't work here, so every card would be held. Run /setup again to find the command${s}, or add ${missing.length === 1 ? "it" : "them"} to "commands", such as "${missing[0] ?? ""}": ["npm", "run", "${missing[0] ?? ""}"], or [] to skip`;
}
