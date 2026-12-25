import { join } from "node:path";

import type { Outcome, RunEvent } from "../pipeline/types.js";
import type { CardState, StateStore } from "./types.js";

/**
 * Local records of a run (refit 4.19), kept on this machine under `.rachetari/` and
 * never committed: a line per committed record would put the same file in every PR
 * branch, and GitHub's merge button ignores `merge=union`, so PRs would conflict.
 * - `events.ndjson`: every runner event with its time, the audit log and the status feed.
 * - `metrics/cards.ndjson`: one line per delivered card, in `metrics/README.md`'s
 *   format v1, so `node scripts/report-week.mjs --metrics .rachetari/metrics` reads it.
 */
export interface RunRecords {
  event(e: RunEvent): void;
  delivered(cs: CardState): void;
  /** Resolves once every line queued so far is written. */
  flush(): Promise<void>;
}

interface Tally {
  start?: number;
  agents: Record<string, number>;
  checks: string[];
  verdict?: "pass" | "block";
}

export function recordPaths(repoPath: string): {
  events: string;
  cards: string;
} {
  const dir = join(repoPath, ".rachetari");
  return {
    events: join(dir, "events.ndjson"),
    cards: join(dir, "metrics", "cards.ndjson"),
  };
}

function prNumber(o: Outcome | undefined): number | null {
  if (o?.kind !== "pr-opened") return null;
  const m = /\/pull\/(\d+)/.exec(o.url);
  return m?.[1] ? Number(m[1]) : null;
}

export function createRecords(o: {
  store: StateStore;
  repoPath: string;
  runId: string;
  now: () => number;
}): RunRecords {
  const paths = recordPaths(o.repoPath);
  const tallies = new Map<string, Tally>();
  let queue: Promise<void> = Promise.resolve();
  const iso = (t: number) => new Date(t).toISOString();
  const append = (path: string, line: object): void => {
    const write = o.store.appendText?.bind(o.store);
    if (!write) return;
    queue = queue
      .then(() => write(path, `${JSON.stringify(line)}\n`))
      .catch(() => undefined);
  };
  const tally = (cardId: string): Tally => {
    let t = tallies.get(cardId);
    if (!t) {
      t = { agents: {}, checks: [] };
      tallies.set(cardId, t);
    }
    return t;
  };

  return {
    event(e) {
      append(paths.events, { t: iso(o.now()), run: o.runId, ...e });
      if (!("cardId" in e)) return;
      const t = tally(e.cardId);
      if (e.type === "card-started") t.start ??= o.now();
      if (e.type === "agent-finished")
        t.agents[e.role] = (t.agents[e.role] ?? 0) + e.costUsd;
      if (e.type === "check-finished")
        t.checks.push(
          e.ok ? "checks: ok" : `checks failed: ${e.failed.join(", ")}`,
        );
      if (e.type === "verdict") t.verdict = e.approved ? "pass" : "block";
    },
    delivered(cs) {
      const t = tally(cs.card.cardId);
      const agentSum = Object.values(t.agents).reduce((a, b) => a + b, 0);
      const end = o.now();
      append(paths.cards, {
        v: 1,
        kind: "card",
        id: cs.card.cardId,
        pr: prNumber(cs.outcome),
        start: t.start === undefined ? null : iso(t.start),
        end: iso(end),
        mine: null,
        cost_usd: cs.costUsd ?? (agentSum || null),
        agents: Object.fromEntries(
          Object.entries(t.agents).map(([role, usd]) => [
            role,
            { cost_usd: usd, usage: null },
          ]),
        ),
        files: null,
        lines: cs.lines ?? null,
        reviewable_lines: null,
        ci_minutes: null,
        checks: t.checks,
        fix_rounds: cs.fixRounds ?? 0,
        verdict: t.verdict ?? null,
        outcome: cs.outcome?.kind ?? null,
        run: o.runId,
        recorded: iso(end),
      });
    },
    flush: () => queue,
  };
}
