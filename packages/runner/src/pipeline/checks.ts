import { buildAgentEnv } from "../preflight/agent-env.js";
import {
  detectDiffFindings,
  detectSecrets,
  detectSkippedTests,
  isTestFile,
  parseNameStatus,
  type ChangedFile,
} from "./diff.js";
import { diffBase } from "./diff-base.js";
import type {
  CheckCommands,
  CheckRun,
  ChecksReport,
  DiffFinding,
  PipelineDeps,
} from "./types.js";
import type { RachetariJson } from "../preflight/types.js";
import { shellForm } from "./permissions.js";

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
 * `setup` and `e2e` are listed only when rachetari.json configures them.
 */
export function describeChecks(
  platform: string,
  commands: Partial<CheckCommands> | undefined,
  base?: string,
): string {
  const cmds = { ...defaultCommands(platform, base), ...commands };
  const line = (id: string, argv: readonly string[]) =>
    `  ${id}: ${argv.length === 0 ? "skipped (not configured)" : shellForm(argv)}`;
  const setup = setupSteps(commands);
  return [
    ...(setup.length > 0
      ? [
          `  setup (in order, before the rest): ${setup.map((s) => s.join(" ")).join("; then ")}`,
        ]
      : []),
    ...(["lint", "typecheck", "tests"] as const).map((id) =>
      line(id, cmds[id]),
    ),
    ...(commands?.e2e ? [line("e2e", commands.e2e)] : []),
  ].join("\n");
}

/** rachetari.json `commands.setup`, or none. */
const setupSteps = (
  commands: Partial<CheckCommands> | undefined,
): readonly string[][] =>
  Array.isArray(commands?.setup) ? commands.setup : [];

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
  /** rachetari.json `agentEnv.pass`: test-scoped variables the commands get. */
  envPass?: readonly string[] | undefined;
  platform: string;
  timeoutMs: number;
  /** Repo-relative path of the card; the builder writes evidence there, so it is in scope. */
  cardPath?: string | undefined;
}

/**
 * The runner's own checks: the setup steps, lint, typecheck, affected tests, e2e, and the
 * diff against scope. A failed setup step fails the checks with its tail, and lint,
 * typecheck, tests and e2e are not run. e2e runs only when configured and only after the
 * other checks passed. Setup steps run before every pass, so they must be safe to repeat.
 */
export async function runChecks(
  deps: Pick<PipelineDeps, "git" | "proc" | "env">,
  o: RunChecksOptions,
): Promise<ChecksReport> {
  const cmds = { ...defaultCommands(o.platform, o.base), ...o.commands };
  const env = buildAgentEnv(deps.env, { pass: o.envPass });
  const exec = async (argv: readonly string[]) => {
    const [bin, ...args] = argv;
    if (!bin) return { ok: false, tail: "no command configured" };
    const r = await deps.proc.run({
      bin,
      args,
      cwd: o.cwd,
      env,
      timeoutMs: o.timeoutMs,
    });
    const ok = r.code === 0 && !r.timedOut;
    return {
      ok,
      tail: ok
        ? ""
        : r.timedOut
          ? "timed out"
          : trimOutput(`${r.stdout}\n${r.stderr}`),
    };
  };
  const runs: CheckRun[] = [];
  const setup = await runSetup(o.commands, exec);
  if (setup) runs.push(setup);
  if (setup?.ok !== false) {
    for (const id of ["lint", "typecheck", "tests"] as const) {
      if (o.commands?.[id]?.length === 0) {
        runs.push({ id, ok: true, tail: SKIPPED, skipped: true });
        continue;
      }
      runs.push({ id, ...(await exec(cmds[id])) });
    }
    const e2e = o.commands?.e2e;
    if (e2e?.length === 0)
      runs.push({ id: "e2e", ok: true, tail: SKIPPED, skipped: true });
    else if (e2e && runs.every((r) => r.ok))
      runs.push({ id: "e2e", ...(await exec(e2e)) });
  }

  const base = await diffBase(deps.git, o.cwd, o.base);
  const d = await deps.git.run(
    ["diff", "--name-status", "-M", `${base}...HEAD`],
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
      ...(await skippedTests(deps, { ...o, base }, files)),
      ...(await committedSecrets(deps, { ...o, base })),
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

/**
 * Secrets any commit of the card adds, also one a later commit takes out again: the
 * branch's history is pushed with it. History that can't be read counts as one.
 */
async function committedSecrets(
  deps: Pick<PipelineDeps, "git">,
  o: RunChecksOptions,
): Promise<DiffFinding[]> {
  const p = await deps.git.run(
    ["log", "-p", "-U0", "--no-color", `${o.base}..HEAD`],
    o.cwd,
  );
  if (p.code === 0 && !p.timedOut) return detectSecrets(p.stdout);
  return [
    {
      kind: "secret",
      path: ".",
      detail: "could not read the card's commits to check them for secrets",
    },
  ];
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

/** The setup steps in order, stopping at the first failure; undefined when none are set. */
async function runSetup(
  commands: Partial<CheckCommands> | undefined,
  exec: (argv: readonly string[]) => Promise<{ ok: boolean; tail: string }>,
): Promise<CheckRun | undefined> {
  const steps: unknown = commands?.setup;
  if (steps === undefined || (Array.isArray(steps) && steps.length === 0))
    return undefined;
  if (
    !Array.isArray(steps) ||
    !steps.every(
      (s) => Array.isArray(s) && s.every((a) => typeof a === "string"),
    )
  )
    return {
      id: "setup",
      ok: false,
      tail: 'commands.setup must be a list of argv lists, such as [["docker", "compose", "up", "-d"]]',
    };
  for (const [i, argv] of (steps as string[][]).entries()) {
    const r = await exec(argv);
    if (!r.ok)
      return {
        id: "setup",
        ok: false,
        tail: `step ${i + 1} of ${steps.length} failed: ${argv.join(" ")}\n${r.tail}`,
      };
  }
  return { id: "setup", ok: true, tail: "" };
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
