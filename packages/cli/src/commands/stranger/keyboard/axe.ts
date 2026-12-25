import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import type { Page } from "./page.js";

const WRAPPERS = ["@axe-core/playwright", "jest-axe", "vitest-axe"];

/** `dir`, and every folder above it. */
const upFrom = (dir: string): string[] =>
  dirname(dir) === dir ? [dir] : [dir, ...upFrom(dirname(dir))];

function installed(dir: string, name: string): string | undefined {
  return upFrom(dir)
    .map((at) => join(at, "node_modules", name))
    .find((path) => existsSync(path));
}

/** The project's own copy of axe-core, straight or through a wrapper it has installed. */
export function findAxe(project: string): string | undefined {
  const wrappers = WRAPPERS.flatMap((name) => installed(project, name) ?? []);
  const places = [project, ...wrappers.map((path) => realpathSync(path))];
  const axe = places
    .map((dir) => installed(dir, "axe-core/axe.min.js"))
    .find((path) => path !== undefined);
  return axe && readFileSync(axe, "utf8");
}

export interface AxeProblem {
  help: string;
  count: number;
}

/** Only what axe itself calls serious or critical. */
export async function runAxe(
  page: Page,
  source: string,
): Promise<AxeProblem[]> {
  await page.run(`${source};undefined`);
  return page.run<AxeProblem[]>(`axe
    .run(document, { resultTypes: ["violations"] })
    .then((r) => r.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => ({ help: v.help, count: v.nodes.length })))`);
}
