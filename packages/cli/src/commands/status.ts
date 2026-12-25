import {
  parseRunProcs,
  parseRunState,
  type RunEvent,
  type RunState,
} from "@arynbht/rachetari-runner";
import { join } from "node:path";

import { eventLine } from "./run.js";
import { repoDir } from "../repo-dir.js";

export interface StatusFlags {
  watch?: boolean;
  json?: boolean;
}

export interface StatusEnv {
  readText(path: string): Promise<string | undefined>;
  out(text: string): void;
  wait(ms: number): Promise<void>;
  /** Is there a process with this pid? */
  alive(pid: number): boolean;
}

type Logged = RunEvent & { t?: string };

function lastEvents(
  eventsText: string | undefined,
  runId: string,
): Map<string, Logged> {
  const last = new Map<string, Logged>();
  for (const line of (eventsText ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line) as Logged & { run?: string };
      if (e.run === runId && "cardId" in e) last.set(e.cardId, e);
    } catch {
      continue;
    }
  }
  return last;
}

function outcomeText(c: RunState["cards"][number]): string {
  const o = c.outcome;
  if (!o) return c.status === "pending" ? "waiting" : (c.step ?? "running");
  if (o.kind === "merged") return `merged ${o.sha.slice(0, 7)}`;
  if (o.kind === "pr-opened") return `PR ${o.url}`;
  if (o.kind === "held") return `HELD ${o.reason}`;
  return `stopped ${o.reason}`;
}

/**
 * One line per card of the current or last run (refit 4.20): id, where it is, the PR or
 * merge, cost, and its last event, from `.rachetari/run.json` and `events.ndjson`.
 * `crashed` is the pid of its runner when that is gone without ending the run.
 */
export function statusText(
  state: RunState | undefined,
  eventsText: string | undefined,
  now: number,
  crashed?: number,
): string {
  if (!state) return "no run yet (.rachetari/run.json is missing)\n";
  const mins = Math.max(0, Math.round((now - state.startedAt) / 60_000));
  const status =
    crashed === undefined
      ? state.status
      : `crashed (its runner, pid ${crashed}, is gone; pick it up with rachetari run --resume --go)`;
  const head = `run ${state.runId}: ${status}${state.stopReason ? ` (${state.stopReason})` : ""}, started ${mins} min ago, ${state.usage.cards} delivered, ${state.usage.reviewableLines} lines`;
  const last = lastEvents(eventsText, state.runId);
  const rows = state.cards.map((c) => {
    const id = c.card.cardId;
    const cost = c.costUsd === undefined ? "" : `  $${c.costUsd.toFixed(2)}`;
    const e = last.get(id);
    const when = e?.t ? ` (${e.t.slice(11, 19)})` : "";
    const tail = e
      ? `  last: ${eventLine(e).replace(`${id}: `, "")}${when}`
      : "";
    return `  ${id.padEnd(8)} ${c.card.gate.padEnd(9)} ${outcomeText(c)}${cost}${tail}`;
  });
  return `${[head, ...rows].join("\n")}\n`;
}

/** `rachetari status [path] [--watch]`. With --watch, redraws on change until the run ends. */
export async function runStatus(
  path: string,
  flags: StatusFlags,
  env: StatusEnv & { now(): number },
): Promise<number> {
  const dir = join(repoDir(path), ".rachetari");
  const read = async () => {
    const state = parseRunState(await env.readText(join(dir, "run.json")));
    const events = await env.readText(join(dir, "events.ndjson"));
    const runner = parseRunProcs(
      await env.readText(join(dir, "run-procs.json")),
    )?.runner;
    const crashed =
      state?.status === "running" && runner && !env.alive(runner.pid)
        ? runner.pid
        : undefined;
    return { state, events, crashed };
  };
  let shown = "";
  for (;;) {
    const { state, events, crashed } = await read();
    const text = flags.json
      ? `${JSON.stringify(state ? { ...state, ...(crashed === undefined ? {} : { crashed: true }) } : null, null, 2)}\n`
      : statusText(state, events, env.now(), crashed);
    if (text !== shown) {
      env.out(flags.watch && shown ? `\n${text}` : text);
      shown = text;
    }
    const going = state?.status === "running" && crashed === undefined;
    if (!flags.watch || !going) return 0;
    await env.wait(2_000);
  }
}
