import { join } from "node:path";

import type { CheckResult, PreflightDeps } from "./types.js";

type Locked = Record<
  string,
  { version?: string; optional?: boolean; link?: boolean }
>;

const id = "installed";

/**
 * The installed packages match the lockfile. A card's worktree links the main checkout's
 * `node_modules`, so packages older than the lockfile fail its checks after the builder has
 * been paid for (docs/workstep-trial-findings.md, F30). Undefined when there is nothing to
 * compare: no npm or pnpm lockfile, or one that can't be read.
 */
export async function checkInstalled(
  deps: PreflightDeps,
  repoPath: string,
): Promise<CheckResult | undefined> {
  const read = async (...parts: string[]): Promise<string | undefined> => {
    try {
      return await deps.fs.readText(join(repoPath, ...parts));
    } catch {
      return undefined;
    }
  };
  const notInstalled = (command: string): CheckResult => ({
    id,
    status: "warn",
    reason: `no packages are installed; run ${command} unless commands.setup does`,
  });

  const pnpm = await read("pnpm-lock.yaml");
  if (pnpm !== undefined) {
    const installed = await read("node_modules", ".pnpm", "lock.yaml");
    if (installed === undefined) return notInstalled("pnpm install");
    const lf = (t: string) => t.replace(/\r\n/g, "\n");
    return lf(pnpm) === lf(installed)
      ? { id, status: "pass", reason: "packages match pnpm-lock.yaml" }
      : {
          id,
          status: "warn",
          reason:
            "the installed packages may not match pnpm-lock.yaml; run pnpm install",
        };
  }

  const wanted = lockedPackages(await read("package-lock.json"));
  if (!wanted) return undefined;
  const have = lockedPackages(await read("node_modules", ".package-lock.json"));
  if (!have) return notInstalled("npm ci");
  const stale = Object.entries(wanted)
    .filter(
      ([path, p]) =>
        path.includes("node_modules/") &&
        !p.optional &&
        !p.link &&
        have[path]?.version !== p.version,
    )
    .map(([path]) => path.replace(/^.*node_modules\//, ""));
  return stale.length === 0
    ? { id, status: "pass", reason: "packages match package-lock.json" }
    : {
        id,
        status: "fail",
        reason: `${stale.length} package(s) don't match package-lock.json, first: ${stale[0]}; run npm ci`,
      };
}

function lockedPackages(text: string | undefined): Locked | undefined {
  if (text === undefined) return undefined;
  try {
    return (JSON.parse(text) as { packages?: Locked }).packages;
  } catch {
    return undefined;
  }
}
