import { buildAgentEnv } from "../preflight/agent-env.js";
import {
  detectDiffFindings,
  detectSkippedTests,
  isTestFile,
  parseNameStatus,
  type ChangedFile,
} from "./diff.js";
import type {
  CheckCommands,
  CheckRun,
  ChecksReport,
  DiffFinding,
  PipelineDeps,
} from "./types.js";
import type { RachetariJson } from "../preflight/types.js";

/**
 * `pnpm` is pnpm.cmd on Windows. The process runner knows how to run a .cmd there
 * (see process.ts), so the name stays `pnpm.cmd`. Affected tests are those changed
 * since `base`, the branch the card is built on.
 */
export function defaultCommands(
  platform: string,
  base = "develop",
): CheckCommands {
  const pnpm = platform === "win32" ? "pnpm.cmd" : "pnpm";
  return {
    lint: [pnpm, "lint"],
    typecheck: [pnpm, "typecheck"],
    // Affected tests only: vitest picks the tests that import a changed file.
    tests: [pnpm, "vitest", "run", "--changed", base],
  };
}

/**
 * One line per check for the agents' brief, so role files can stay neutral: they say
 * "run the checks the brief lists" instead of naming a package manager (trial F28).
 */
export function describeChecks(
  platform: string,
  commands: Partial<CheckCommands> | undefined,
  base?: string,
): string {
  const cmds = { ...defaultCommands(platform, base), ...commands };
  return (["lint", "typecheck", "tests"] as const)
    .map((id) => {
      const argv = cmds[id];
      return `  ${id}: ${argv.length === 0 ? "skipped (not configured)" : argv.join(" ")}`;
    })
    .join("\n");
}

/** Tail of a check the repo turned off with an empty command list. */
export const SKIPPED = "skipped (not configured)";

const FAILURE_LINE = /\b(FAIL|✗|×|error|Error|failed|AssertionError)\b/;

/** Keeps failure lines (with one line of context) plus the last `tailLines`. Short output passes whole. */
export function trimOutput(
  text: string,
  tailLines = 25,
  maxChars = 4000,
): string {
  const lines = text.split(/\r?\n/);
  if (lines.length <= tailLines * 2) return text.trim().slice(-maxChars);
  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (FAILURE_LINE.test(l) && keep.size < 60) {
      keep.add(i);
      if (i + 1 < lines.length) keep.add(i + 1);
    }
  });
  for (let i = lines.length - tailLines; i < lines.length; i++) keep.add(i);
  const picked = [...keep].sort((a, b) => a - b).map((i) => lines[i] ?? "");
  return picked.join("\n").trim().slice(-maxChars);
}

export interface RunChecksOptions {
  cwd: string;
  base: string;
  filesInScope: string[];
  riskPaths: RachetariJson["riskPaths"];
  commands?: Partial<CheckCommands> | undefined;
  platform: string;
  timeoutMs: number;
  /** Repo-relative path of the card; the builder writes evidence there, so it is in scope. */
  cardPath?: string | undefined;
}

/** The runner's own checks: lint, typecheck, affected tests, and the diff against scope. */
export async function runChecks(
  deps: Pick<PipelineDeps, "git" | "proc" | "env">,
  o: RunChecksOptions,
): Promise<ChecksReport> {
  const cmds = { ...defaultCommands(o.platform, o.base), ...o.commands };
  const runs: CheckRun[] = [];
  for (const id of ["lint", "typecheck", "tests"] as const) {
    const [bin, ...args] = cmds[id];
    if (o.commands?.[id]?.length === 0) {
      runs.push({ id, ok: true, tail: SKIPPED, skipped: true });
      continue;
    }
    if (!bin) {
      runs.push({ id, ok: false, tail: "no command configured" });
      continue;
    }
    const r = await deps.proc.run({
      bin,
      args,
      cwd: o.cwd,
      env: buildAgentEnv(deps.env),
      timeoutMs: o.timeoutMs,
    });
    const ok = r.code === 0 && !r.timedOut;
    runs.push({
      id,
      ok,
      tail: ok
        ? ""
        : r.timedOut
          ? "timed out"
          : trimOutput(`${r.stdout}\n${r.stderr}`),
    });
  }

  const d = await deps.git.run(
    ["diff", "--name-status", "-M", `${o.base}...HEAD`],
    o.cwd,
  );
  let findings: DiffFinding[] = [];
  if (d.code !== 0 || d.timedOut) {
    runs.push({
      id: "scope",
      ok: false,
      tail: `git diff failed: ${d.stderr.trim().slice(0, 200)}`,
    });
  } else {
    const files = parseNameStatus(d.stdout);
    findings = [
      ...detectDiffFindings(files, o.riskPaths, o.filesInScope, o.cardPath),
      ...(await skippedTests(deps, o, files)),
    ];
    const outside = findings.filter((f) => f.kind === "out-of-scope");
    runs.push({
      id: "scope",
      ok: outside.length === 0,
      tail: outside.map((f) => `${f.path}: ${f.detail}`).join("\n"),
    });
  }
  const stopAndAsk = findings.filter(
    (f) => f.kind !== "out-of-scope" && !f.forOwner,
  );
  return {
    ok: runs.every((r) => r.ok) && stopAndAsk.length === 0,
    runs,
    stopAndAsk,
    forOwner: findings.filter((f) => f.forOwner),
    outOfScope: findings.filter((f) => f.kind === "out-of-scope"),
  };
}

/** Skipped tests in the changed test files; a diff that can't be read counts as one. */
async function skippedTests(
  deps: Pick<PipelineDeps, "git">,
  o: RunChecksOptions,
  files: ChangedFile[],
): Promise<DiffFinding[]> {
  const tests = files
    .filter((f) => f.status !== "D" && isTestFile(f.path))
    .map((f) => f.path);
  if (tests.length === 0) return [];
  const p = await deps.git.run(
    ["diff", "-U0", `${o.base}...HEAD`, "--", ...tests],
    o.cwd,
  );
  if (p.code === 0 && !p.timedOut) return detectSkippedTests(p.stdout);
  return tests.map((path) => ({
    kind: "test-skipped",
    path,
    detail: "could not read the test diff to check for skipped tests",
  }));
}

/** Checks skipped on purpose, for the report. */
export function skippedChecks(report: ChecksReport): string[] {
  return report.runs.filter((r) => r.skipped).map((r) => r.id);
}

export function failureTail(report: ChecksReport): string {
  return report.runs
    .filter((r) => !r.ok)
    .map((r) => `## ${r.id}\n${r.tail}`)
    .join("\n\n");
}
