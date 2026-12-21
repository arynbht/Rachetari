import picomatch from "picomatch";

import type { RachetariJson } from "../preflight/types.js";
import type { DiffFinding } from "./types.js";

export interface ChangedFile {
  /** A added, M modified, D deleted, R renamed (path is the new one; oldPath the old). */
  status: "A" | "M" | "D" | "R";
  path: string;
  oldPath?: string;
}

/** Parses `git diff --name-status` (tab separated). */
export function parseNameStatus(out: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [code = "", a = "", b] = line.split("\t");
    const s = code[0];
    if (s === "R" && b) files.push({ status: "R", oldPath: a, path: b });
    else if (s === "A" || s === "M" || s === "D")
      files.push({ status: s, path: a });
    else if (s === "C" && b) files.push({ status: "A", path: b });
    else if (a) files.push({ status: "M", path: a });
  }
  return files;
}

const TEST_FILE = /(^|\/)(__tests__\/|[^/]+\.(test|spec)\.[cm]?[jt]sx?$)/;
const norm = (p: string) => p.split("\\").join("/");

/** A scope entry is an exact file, a folder (trailing slash or no dot) or a glob. */
export function inScope(path: string, scope: string[]): boolean {
  const p = norm(path);
  return scope.some((raw) => {
    const s = norm(raw).replace(/^\.\//, "");
    if (/[*?{[]/.test(s)) return picomatch(s, { dot: true })(p);
    return p === s || p.startsWith(s.endsWith("/") ? s : `${s}/`);
  });
}

/**
 * Evidence and screenshot folders: a builder saves proof of its criteria there, so they
 * are in every card's scope (trial F16). Risk-path and test detectors still apply.
 */
export const EVIDENCE_SCOPE = [
  "**/evidence/**",
  "**/screenshots/**",
  "**/ui-shots/**",
  "**/shots/**",
];

const GROUP_KIND: Record<string, DiffFinding["kind"]> = {
  dependencies: "dependency",
  migrations: "migration",
  ciAgentConfig: "ci-agent-config",
};

/**
 * Detectors for the stop-and-ask diffs (CLAUDE.md rule 4) plus the scope check.
 * A path is reported once per matching risk group, so a file in two groups shows twice.
 */
export function detectDiffFindings(
  files: ChangedFile[],
  riskPaths: RachetariJson["riskPaths"],
  filesInScope: string[],
  cardPath?: string,
): DiffFinding[] {
  const found: DiffFinding[] = [];
  const card =
    cardPath === undefined ? undefined : norm(cardPath).replace(/^\.\//, "");
  const matchers = Object.entries(riskPaths).map(
    ([group, globs]) => [group, picomatch(globs, { dot: true })] as const,
  );
  for (const f of files) {
    const paths = f.oldPath ? [f.path, f.oldPath] : [f.path];
    for (const path of paths) {
      for (const [group, match] of matchers) {
        if (match(norm(path)))
          found.push({
            kind: GROUP_KIND[group] ?? "risk-path",
            path,
            detail: `matches risk group "${group}"`,
          });
      }
    }
    if (
      TEST_FILE.test(norm(f.path)) ||
      (f.oldPath && TEST_FILE.test(f.oldPath))
    ) {
      if (f.status === "D")
        found.push({
          kind: "test-deleted",
          path: f.path,
          detail: "existing test deleted",
        });
      else if (f.status === "M" || f.status === "R")
        found.push({
          kind: "test-changed",
          path: f.path,
          detail: "existing test changed",
        });
    }
    if (
      norm(f.path) !== card &&
      !inScope(f.path, filesInScope) &&
      !inScope(f.path, EVIDENCE_SCOPE)
    )
      found.push({
        kind: "out-of-scope",
        path: f.path,
        detail: "not in the card's Files in scope",
      });
  }
  return found;
}
