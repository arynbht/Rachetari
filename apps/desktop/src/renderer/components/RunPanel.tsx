import { Card } from "@/components/ui/card";
import { ago, useNow } from "@/lib/time";

import type { RunCard, RunStep, RunView } from "../../shared/run";

// The runner's current or last run on Now: how it stands, then each card's
// step, cost and last event. run.json still says "running" after a crash, so a
// run is never shown as going without how long ago it last said anything.

/**
 * An agent's time limit is 30 minutes and a check's 20: a run that has said
 * nothing for longer than either has probably stopped.
 */
const QUIET_MS = 35 * 60_000;

const STEP_TONE: Record<RunStep, string> = {
  waiting: "text-muted-foreground",
  building: "text-sky-400",
  checks: "text-sky-400",
  review: "text-sky-400",
  merging: "text-sky-400",
  merged: "text-emerald-400",
  done: "text-emerald-400",
  pr: "text-sky-300",
  held: "text-amber-300",
  stopped: "text-amber-300",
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
  const heard = run.last?.at ?? null;
  const quiet = active && heard !== null && now - Date.parse(heard) > QUIET_MS;
  return (
    <span
      className={`font-medium ${quiet ? "text-amber-300" : STEP_TONE[run.step]}`}
    >
      {run.label}
      {quiet && `, last heard ${ago(heard, now)}`}
      {run.costUsd !== null && (
        <span className="font-normal text-muted-foreground">
          {" "}
          · {usd(run.costUsd)}
        </span>
      )}
    </span>
  );
}

function RunCardRow({
  card,
  now,
  onOpenTask,
}: {
  card: RunCard;
  now: number;
  onOpenTask: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpenTask(card.id)}
        className="w-full space-y-0.5 px-4 py-2 text-left text-xs hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-baseline gap-2">
          <span className="shrink-0 font-mono text-muted-foreground">
            {card.id}
          </span>{" "}
          <span className="min-w-0 flex-1 truncate text-sm">{card.title}</span>{" "}
          <span className="shrink-0">
            <RunStepLabel run={card} />
          </span>
        </span>
        {card.held && (
          <span className="block break-words text-amber-300">
            {card.held.reason.replaceAll("-", " ")}
            {card.held.detail && `: ${card.held.detail.split("\n")[0]}`}
          </span>
        )}
        {card.last && (
          <span className="block break-words text-muted-foreground">
            Last: {card.last.text}
            {card.last.at && `, ${ago(card.last.at, now)}`}
          </span>
        )}
      </button>
    </li>
  );
}

/** How the run stands, in one line. */
function headline(run: RunView, now: number): string {
  const heard = run.lastEventAt ?? run.startedAt;
  const since = heard ? ago(heard, now) : null;
  const running = run.status === "running";
  return [
    running
      ? `Running as of its last event${since ? `, ${since}` : ""}`
      : `Last run: ${run.status}${run.stopReason ? ` (${run.stopReason})` : ""}${since ? `, ${since}` : ""}`,
    running && run.startedAt ? `started ${ago(run.startedAt, now)}` : null,
    `${run.delivered} delivered`,
    `${run.lines} ${run.lines === 1 ? "line" : "lines"}`,
    usd(run.costUsd),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function RunPanel({
  run,
  onOpenTask,
}: {
  run: RunView;
  onOpenTask: (id: string) => void;
}) {
  const now = useNow(true);
  const heard = run.lastEventAt ?? run.startedAt;
  const quiet =
    run.status === "running" &&
    (heard === null || now - Date.parse(heard) > QUIET_MS);
  return (
    <section aria-labelledby="now-run" className="space-y-2">
      <h3 id="now-run" className="text-sm font-semibold">
        Run
      </h3>
      <Card className="overflow-hidden">
        <div className="space-y-1 border-b border-border/60 px-4 py-2 text-xs">
          <p className="tabular-nums">{headline(run, now)}</p>
          {quiet && (
            <p className="text-amber-300">
              It has been quiet for longer than a step may take, so it may have
              stopped or crashed. Check its terminal; if it&apos;s gone, carry
              on with <code>rachetari run --resume --go</code>.
            </p>
          )}
        </div>
        <ul className="divide-y divide-border/60">
          {run.cards.map((c) => (
            <RunCardRow key={c.id} card={c} now={now} onOpenTask={onOpenTask} />
          ))}
        </ul>
      </Card>
    </section>
  );
}
