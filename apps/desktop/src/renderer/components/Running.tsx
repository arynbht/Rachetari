import { Card } from "@/components/ui/card";
import { span } from "@/lib/time";

import type { NowRunning } from "../../shared/ipc";
import { CiBadge } from "./CiBadge";
import { useCiState } from "./CiLine";

function RunningRow({ card, now }: { card: NowRunning; now: number }) {
  const ci = useCiState();
  const parts = [
    card.heldBy ? `held by ${card.heldBy}` : "held by nobody",
    card.lastCommitAt
      ? `last commit ${span(now - Date.parse(card.lastCommitAt))} ago`
      : "no commit yet",
  ];
  return (
    <li className="space-y-0.5 px-4 py-2.5">
      <p className="flex items-center gap-2 text-sm">
        <span className="shrink-0 font-mono text-xs text-muted-foreground">
          {card.id}
        </span>
        <span className="truncate">{card.title}</span>
        <span className="ml-auto shrink-0">
          <CiBadge branch={card.branch} state={ci} />
        </span>
      </p>
      <p className="text-xs text-sky-400">{parts.join(" · ")}</p>
      {card.nextStep && (
        <p className="text-xs">
          <span className="text-muted-foreground">Next: </span>
          {card.nextStep}
        </p>
      )}
    </li>
  );
}

/** The cards someone holds; the runner's own are in the run above. */
export function RunningSection({
  running,
  now,
  hasRun,
}: {
  running: NowRunning[];
  now: number;
  hasRun: boolean;
}) {
  return (
    <section aria-labelledby="now-running" className="space-y-2">
      <h3 id="now-running" className="text-sm font-semibold">
        Running
      </h3>
      {running.length > 0 ? (
        <Card>
          <ul className="divide-y divide-border/60">
            {running.map((c) => (
              <RunningRow key={c.branch} card={c} now={now} />
            ))}
          </ul>
        </Card>
      ) : (
        <p className="text-xs text-muted-foreground">
          {hasRun
            ? "No card is in progress outside the run."
            : "No card is in progress."}
        </p>
      )}
    </section>
  );
}
