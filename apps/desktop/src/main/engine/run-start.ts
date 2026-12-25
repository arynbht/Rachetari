// Starting, carrying on and stopping a run from the shell. It runs Rachetari's own
// command: without `--go`, which only prints the plan, and then with it. The run is
// a process of its own, so closing the window doesn't end it. Nothing here merges,
// pushes or readies a PR: that's the run's, under the rules it always has.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

import { createFileStore, parseRunState } from "@arynbht/rachetari-runner";
import { z } from "zod";

import { IpcChannel } from "../../shared/ipc";
import {
  type PlannedRunCard,
  type RunPlan,
  RunPlanRequest,
  RunPlanResult,
  RunStartRequest,
  RunStartResult,
  RunStopRequest,
  RunStopResult,
} from "../../shared/run-start";
import { killTree } from "../kit/git-run";
import { parseCard } from "../kit/parse";
import type { RunProcesses } from "../kit/run-process";

/** `rachetari run --json`, as far as the shell shows it. */
const Printed = z.object({
  refused: z.boolean(),
  base: z.string(),
  cards: z.array(
    z.object({
      cardId: z.string(),
      cardText: z.string(),
      gate: z.enum(["low", "needs-you"]),
      dependsOn: z.array(z.string()).default([]),
    }),
  ),
  skipped: z.array(z.object({ file: z.string(), reason: z.string() })),
  answered: z.array(z.object({ cardId: z.string(), answer: z.string() })),
  waiting: z.array(z.string()),
  preflight: z.array(
    z.object({
      cardId: z.string(),
      report: z.object({
        results: z.array(
          z.object({ id: z.string(), status: z.string(), reason: z.string() }),
        ),
      }),
    }),
  ),
  roleFiles: z.array(z.string()),
  mode: z.object({ deliver: z.enum(["merge", "pr"]) }),
});
type Printed = z.infer<typeof Printed>;

const PLAN_MS = 2 * 60_000;
const START_MS = 90_000;
const MAX_OUTPUT = 16 * 1024 * 1024;

const no = (reason: string) => ({ ok: false as const, reason });
const ended = (s: string) => s.trim().replace(/\.$/, "");

/** What the window's own launch put in the environment, which a run mustn't see. */
const SHELLS_OWN = /^(ELECTRON_|NODE_ENV|VITE_|npm_|RACHETARI_E2E$)/i;

export const runEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(
    Object.entries(env).filter(([name]) => !SHELLS_OWN.test(name)),
  );

/**
 * Rachetari's command, from the checkout this shell runs in, so the two are the same
 * version. Under E2E it's RACHETARI_CLI (a JSON argument array), or none at all, so
 * no e2e ever starts a real run.
 */
export function runCommand(e2e: boolean, appPath: string): string[] | null {
  if (e2e) {
    const set = process.env.RACHETARI_CLI;
    return set ? z.array(z.string()).parse(JSON.parse(set)) : null;
  }
  const script = resolve(appPath, "../../packages/cli/dist/bin.js");
  return existsSync(script) ? ["node", script] : null;
}

const NO_COMMAND =
  "Rachetari's command isn't built. Run `pnpm build` in Rachetari's folder, then try again";

/** The command's own words for a refusal, without its name in front. */
const refusal = (stderr: string): string => {
  const line = stderr
    .split(/\r?\n/)
    .findLast((l) => l.startsWith("rachetari run: "));
  return ended(
    line?.slice("rachetari run: ".length) ??
      stderr.trim().split(/\r?\n/).at(-1) ??
      "",
  );
};

/** Runs the command to its end and gives back what it printed. */
function printed(
  command: string[],
  args: string[],
  cwd: string,
): Promise<{ stdout: string; stderr: string }> {
  const [bin = "", ...first] = command;
  return new Promise((done, fail) => {
    const child = spawn(bin, [...first, ...args], {
      cwd,
      env: runEnv(process.env),
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const stop = (why: string) => {
      killTree(child);
      fail(new Error(why));
    };
    const timer = setTimeout(
      () => stop("the plan took too long to read"),
      PLAN_MS,
    );
    child.stdout.setEncoding("utf8").on("data", (d: string) => {
      stdout += d;
      if (stdout.length > MAX_OUTPUT) stop("the plan is too long to show");
    });
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      fail(err);
    });
    child.on("close", () => {
      clearTimeout(timer);
      done({ stdout, stderr });
    });
  });
}

const failures = (p: Printed["preflight"][number]) =>
  p.report.results.filter((r) => r.status === "fail");

function planned(p: Printed): PlannedRunCard[] {
  const inRun = new Set(p.cards.map((c) => c.cardId));
  return p.cards.map((c) => {
    const checks = p.preflight.find((x) => x.cardId === c.cardId);
    return {
      id: c.cardId,
      title: parseCard(c.cardText)?.title || c.cardId,
      delivers: c.gate === "low" && p.mode.deliver === "merge" ? "merge" : "pr",
      after: c.dependsOn.filter((d) => inRun.has(d)),
      problem: (checks && failures(checks)[0]?.reason) || null,
      answered: p.answered.some((a) => a.cardId === c.cardId),
    };
  });
}

/** What would start, down to each card's text: any change to it is another plan. */
const markOf = (p: Printed, resume: boolean): string =>
  createHash("sha256")
    .update(JSON.stringify([resume, p.base, p.mode, p.cards, p.answered]))
    .digest("hex");

/** Cards held on a question in the saved run, which a fresh start would replace. */
async function heldOnQuestion(repo: string): Promise<string[]> {
  const state = parseRunState(
    await createFileStore().readText(join(repo, ".rachetari", "run.json")),
  );
  return (state?.cards ?? []).flatMap(({ card, outcome }) =>
    outcome?.kind === "held" && outcome.reason === "builder-question"
      ? [card.cardId]
      : [],
  );
}

export class RunStarter {
  /** Repos with a start under way, so two clicks can't start two runs. */
  private readonly starting = new Set<string>();

  constructor(
    private readonly command: string[] | null,
    private readonly processes: RunProcesses,
  ) {}

  /** What would run, from the command itself; starts nothing. */
  async plan(repo: string, resume: boolean): Promise<RunPlanResult> {
    if (!this.command) return no(NO_COMMAND);
    const args = ["run", repo, "--json", ...(resume ? ["--resume"] : [])];
    const { stdout, stderr } = await printed(this.command, args, repo);
    if (!stdout.trim())
      return no(refusal(stderr) || "the plan came back empty");
    const read = Printed.safeParse(JSON.parse(stdout));
    if (!read.success) return no("the plan isn't one this window can read");
    const p = read.data;
    const every = p.preflight.flatMap(failures);
    const plan: RunPlan = {
      mark: markOf(p, resume),
      resume,
      base: p.base,
      cards: planned(p),
      skipped: p.skipped.map((s) => ({
        card: s.file.replace(/\.md$/, ""),
        reason: s.reason,
      })),
      waiting: p.waiting,
      drops: resume ? [] : await heldOnQuestion(repo),
      notes: p.roleFiles,
      blocked: p.refused
        ? (every[0]?.reason ?? "a check that every card needs has failed")
        : null,
    };
    return { ok: true, plan };
  }

  /** Starts the plan with this mark, or says why not. */
  async start(
    repo: string,
    { resume, mark }: Pick<RunStartRequest, "resume" | "mark">,
  ): Promise<RunStartResult> {
    if (this.starting.has(repo)) return no("it's starting already");
    this.starting.add(repo);
    try {
      if (await this.going(repo))
        return no("a run is still going, so this one would get in its way");
      const now = await this.plan(repo, resume);
      if (!now.ok) return now;
      if (now.plan.mark !== mark)
        return {
          ...no("the cards have changed, so here is the plan again"),
          plan: now.plan,
        };
      if (now.plan.blocked) return no(ended(now.plan.blocked));
      return await this.launch(repo, now.plan);
    } finally {
      this.starting.delete(repo);
    }
  }

  async stop(repo: string): Promise<RunStopResult> {
    return (await this.processes.stop(repo))
      ? { ok: true }
      : no("it wasn't started here, so stop it in its terminal with Ctrl+C");
  }

  /** run.json says a run is going, and there is a run's process on the machine. */
  private async going(repo: string): Promise<boolean> {
    const state = parseRunState(
      await createFileStore().readText(join(repo, ".rachetari", "run.json")),
    );
    return state?.status === "running" && (await this.processes.going(repo));
  }

  private async launch(repo: string, plan: RunPlan): Promise<RunStartResult> {
    const [bin = "", ...first] = this.command ?? [];
    const dir = join(repo, ".rachetari");
    await mkdir(dir, { recursive: true });
    const said = join(dir, "shell-run.log");
    const log = await open(said, "w");
    const saved = () =>
      stat(join(dir, "run.json")).then(
        (s) => s.mtimeMs,
        () => 0,
      );
    const before = await saved();
    // `run <repo>` names the repo in the command line, which is how Stop finds it.
    const which = plan.resume
      ? ["--resume"]
      : ["--cards", plan.cards.map((c) => c.id).join(",")];
    const child = spawn(bin, [...first, "run", repo, ...which, "--go"], {
      cwd: repo,
      env: runEnv(process.env),
      detached: true,
      windowsHide: true,
      stdio: ["ignore", log.fd, log.fd],
    });
    let exit: number | null | undefined;
    let failed: string | null = null;
    child.on("exit", (code) => (exit = code));
    child.on("error", (err) => (failed = err.message));
    child.unref();
    await log.close();
    // It's going once it has saved its state; until then it can still refuse.
    for (const until = Date.now() + START_MS; Date.now() < until;) {
      if (failed !== null) return no(ended(failed));
      if (exit !== undefined && exit !== 0)
        return no(
          refusal(await readFile(said, "utf8").catch(() => "")) ||
            "it ended before it began",
        );
      if (exit === 0 || (await saved()) !== before) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    this.processes.started(repo);
    return { ok: true };
  }
}

export function registerRunStart(
  ipc: {
    handle(channel: string, fn: (e: unknown, raw: unknown) => unknown): void;
  },
  registered: (asked: string) => Promise<string>,
  runs: RunStarter,
): void {
  ipc.handle(IpcChannel.RunPlan, async (_e, raw) => {
    const { repoPath, resume } = RunPlanRequest.parse(raw);
    return RunPlanResult.parse(
      await runs.plan(await registered(repoPath), resume),
    );
  });
  ipc.handle(IpcChannel.RunStart, async (_e, raw) => {
    const { repoPath, ...plan } = RunStartRequest.parse(raw);
    return RunStartResult.parse(
      await runs.start(await registered(repoPath), plan),
    );
  });
  ipc.handle(IpcChannel.RunStop, async (_e, raw) => {
    const { repoPath } = RunStopRequest.parse(raw);
    return RunStopResult.parse(await runs.stop(await registered(repoPath)));
  });
}
