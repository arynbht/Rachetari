import type { ReactNode } from "react";

import { ago, span, useNow } from "@/lib/time";

import type { RunCard, RunStep, RunView } from "../../shared/run";

// The runner's current or last run: a card's step and cost on the Cards tab, and
// the run itself on Now. run.json still says "running" after a crash, so a run
// is never shown as going once it has said nothing for too long.

/**
 * An agent's time limit is 30 minutes and a check's 20: a run that has said
 * nothing for longer than either has probably stopped.
 */
const QUIET_MS = 35 * 60_000;

const STEP_TONE: Record<RunStep, string> = {
  waiting: "text-muted-foreground",
  building: "text-run",
  checks: "text-run",
  review: "text-run",
  merging: "text-run",
  merged: "text-ok",
  done: "text-ok",
  pr: "text-run",
  held: "text-need",
  stopped: "text-need",
};

const usd = (n: number) => `$${n.toFixed(2)}`;

const ACTIVE: RunStep[] = ["building", "checks", "review", "merging"];

/**
 * A card's step in the run, in its colour, with what it has cost. A step that
 * has gone quiet says so: the run may have crashed on it.
 */
export function RunStepLabel({ run }: { run: RunCard }) {
  const active = ACTIVE.includes(run.step);
  const now = useNow(active);
  const quiet = quietSince(run, now);
  return (
    <span
      className={`font-medium ${quiet ? "text-need" : STEP_TONE[run.step]}`}
    >
      {run.label}
      {quiet && `, last heard ${quiet} ago`}
      {run.costUsd !== null && (
        <span className="font-normal text-muted-foreground">
          {" "}
          · {usd(run.costUsd)}
        </span>
      )}
    </span>
  );
}

/** How long a card's step has said nothing, once that is too long, or null. */
export function quietSince(run: RunCard, now: number): string | null {
  const heard = run.last?.at ?? null;
  if (heard === null || !ACTIVE.includes(run.step)) return null;
  const ms = now - Date.parse(heard);
  return ms > QUIET_MS ? span(ms) : null;
}

/** The run itself in a sentence or two, under Now's Running column. */
export function RunLine({
  run,
  now,
  children,
}: {
  run: RunView;
  now: number;
  /** What can be done about it: stopping it, or carrying it on. */
  children?: ReactNode;
}) {
  const heard = run.lastEventAt ?? run.startedAt;
  const running = run.status === "running";
  const quiet =
    running && (heard === null || now - Date.parse(heard) > QUIET_MS);
  const said = [
    running && run.startedAt && `Started ${ago(run.startedAt, now)}`,
    !running && `${run.status}${heard ? ` ${ago(heard, now)}` : ""}`,
    `${run.delivered} delivered`,
    usd(run.costUsd),
  ].filter(Boolean);
  return (
    <div
      role="group"
      aria-label="The run"
      className="mx-0.5 mt-3 space-y-1 text-sm text-muted-foreground"
    >
      <p className="first-letter:uppercase">{said.join(", ")}</p>
      {!running && run.stopReason && <p>It stopped: {run.stopReason}.</p>}
      {quiet && (
        <p className="text-need">
          No word{heard ? ` for ${span(now - Date.parse(heard))}` : ""}, so it
          may be stuck. Stop it, then resume it.
        </p>
      )}
      {children}
    </div>
  );
}
