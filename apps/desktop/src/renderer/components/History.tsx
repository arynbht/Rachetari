import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Docs } from "@/components/Docs";
import { Button } from "@/components/ui/button";
import { RecentEvents } from "@/components/RecentEvents";
import { Card } from "@/components/ui/card";
import { errorMessage } from "@/lib/errors";
import { renderMarkdown } from "@/lib/markdown";
import type { Tone } from "@/lib/now-cards";
import { when } from "@/lib/time";
import { historySays } from "@/lib/tones";

import type { HistoryNight, HistoryView } from "../../shared/ipc";

import { Page } from "./Page";
import { Ticks } from "./Ticks";

type Done = HistoryView["done"][number];

/** How a finished card's outcome (its Status) looks; anything else is grey. */
const LANDED = { row: "bg-ok-tint", text: "text-ok" };
const OUTCOME: Record<string, { label: string; row: string; text: string }> = {
  done: { label: "Done", ...LANDED },
  merged: { label: "Merged", ...LANDED },
  unreadable: { label: "Unreadable", row: "bg-bad-tint", text: "text-bad" },
};

const outcomeOf = (t: Done) =>
  OUTCOME[t.status.toLowerCase()] ?? {
    label: t.status,
    row: "bg-next-tint",
    text: "text-muted-foreground",
  };

/** One night report, rendered, once it's picked. */
function NightReport({ repoPath, date }: { repoPath: string; date: string }) {
  const [night, setNight] = useState<HistoryNight | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    window.rachetari.history.night(repoPath, date).then(
      (next) => live && setNight(next),
      (err: unknown) => live && setError(errorMessage(err)),
    );
    return () => {
      live = false;
    };
  }, [repoPath, date]);
  if (error)
    return (
      <p className="text-sm text-bad" role="alert">
        {error}
      </p>
    );
  if (!night)
    return <p className="text-sm text-muted-foreground">Loading {date}…</p>;
  return (
    <article
      aria-label={`Night report ${date}`}
      className="doc-prose"
      dangerouslySetInnerHTML={{ __html: renderMarkdown(night.markdown) }}
    />
  );
}

/** Every finished card in the colour of how it ended, by outcome when asked. */
function FinishedCards({
  done,
  onOpenTask,
}: {
  done: Done[];
  onOpenTask: (id: string) => void;
}) {
  const [filter, setFilter] = useState("all");
  /** The outcomes present, in the order they first appear, for the filters. */
  const outcomes = [...new Set(done.map((t) => t.status.toLowerCase()))];
  const filteredTasks =
    filter === "all"
      ? done
      : done.filter((t) => t.status.toLowerCase() === filter);
  return (
    <section aria-labelledby="history-tasks" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="history-tasks" className="text-[17px] font-semibold">
          Finished cards
        </h3>
        <div
          className="flex flex-wrap gap-1"
          role="group"
          aria-label="Filter by outcome"
        >
          {["all", ...outcomes].map((kind) => (
            <Button
              key={kind}
              size="sm"
              variant={filter === kind ? "secondary" : "ghost"}
              aria-pressed={filter === kind}
              onClick={() => setFilter(kind)}
            >
              {kind === "all"
                ? `All (${done.length})`
                : `${OUTCOME[kind]?.label ?? kind} (${
                    done.filter((t) => t.status.toLowerCase() === kind).length
                  })`}
            </Button>
          ))}
        </div>
      </div>

      {filteredTasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {done.length === 0
            ? "No finished cards yet: /done moves a card to cards/done/."
            : "No finished cards match this filter."}
        </p>
      ) : (
        <table className="w-full border-separate border-spacing-x-0 border-spacing-y-1 text-left text-[13px] tabular-nums">
          <caption className="sr-only">Finished cards, newest first</caption>
          <thead className="text-muted-foreground">
            <tr>
              <th scope="col" className="px-3.5 py-1 font-medium">
                Task
              </th>
              <th scope="col" className="py-1.5 pr-2 font-medium">
                Outcome
              </th>
              <th scope="col" className="py-1.5 pr-2 font-medium">
                PR
              </th>
              <th scope="col" className="py-1.5 font-medium">
                Closed
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredTasks.map((t) => {
              const meta = outcomeOf(t);
              return (
                <tr
                  key={t.path}
                  className={`align-top [&>*:first-child]:rounded-l-lg [&>*:last-child]:rounded-r-lg ${meta.row}`}
                >
                  <th
                    scope="row"
                    className="px-3.5 py-2.5 text-left font-normal"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenTask(t.id)}
                      className="rounded text-left font-semibold underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t.id}
                      {t.title ? ` · ${t.title}` : ""}
                    </button>
                  </th>
                  <td className="py-2.5 pr-2">
                    <span className={`font-semibold ${meta.text}`}>
                      {meta.label}
                    </span>
                  </td>
                  <td className="py-2.5 pr-2">
                    {t.pr === null ? "–" : `#${t.pr}`}
                  </td>
                  <td className="py-2.5 pr-3.5 text-muted-foreground">
                    {t.closedAt ? when(t.closedAt) : "–"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function History({
  repoPath,
  onOpenTask,
  onTone,
}: {
  repoPath: string;
  /** Show a card's detail in the Tasks tab. */
  onOpenTask: (id: string) => void;
  onTone: (tone: Tone) => void;
}) {
  const [data, setData] = useState<HistoryView | null>(null);
  const [night, setNight] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await window.rachetari.history.get(repoPath));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [repoPath]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Page
      name="History"
      says={historySays(data)}
      onTone={onTone}
      detail={
        data && (
          <p className="tabular-nums">
            {data.nights.length} night{" "}
            {data.nights.length === 1 ? "report" : "reports"}
          </p>
        )
      }
      aside={
        <Button
          variant="secondary"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      }
    >
      <div className="space-y-8">
        {error && (
          <p
            className="rounded-lg bg-bad-tint px-3.5 py-2.5 text-sm text-bad"
            role="alert"
          >
            {error}
          </p>
        )}

        {loading && !data ? (
          <p className="text-sm text-muted-foreground">Loading history…</p>
        ) : data ? (
          <div className="space-y-8">
            <FinishedCards done={data.done} onOpenTask={onOpenTask} />

            <section aria-labelledby="history-nights" className="space-y-3">
              <h3 id="history-nights" className="text-[17px] font-semibold">
                Night reports
              </h3>
              {data.nights.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No night reports yet.
                </p>
              ) : (
                <div className="grid gap-4 md:grid-cols-[12rem_1fr]">
                  <ul className="space-y-1">
                    {data.nights.map((n) => (
                      <li key={n.date}>
                        <button
                          type="button"
                          onClick={() => setNight(n.date)}
                          aria-current={night === n.date ? "true" : undefined}
                          className={`w-full rounded-lg px-3 py-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            night === n.date
                              ? "bg-secondary"
                              : "hover:bg-secondary/60"
                          }`}
                        >
                          <span className="block font-medium">{n.date}</span>
                          <span className="block text-muted-foreground">
                            {n.merged} merged · {n.held} held
                            {n.blocked > 0 && ` · ${n.blocked} blocked`}
                          </span>
                          <Ticks
                            className="mt-1.5"
                            counts={[
                              { n: n.merged, fill: "bg-ok" },
                              { n: n.held, fill: "bg-need-strong" },
                              { n: n.blocked, fill: "bg-bad" },
                            ]}
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <Card className="min-w-0 p-4">
                    {night ? (
                      <NightReport repoPath={repoPath} date={night} />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Pick a night to read its report.
                      </p>
                    )}
                  </Card>
                </div>
              )}
            </section>
          </div>
        ) : null}

        <RecentEvents repoPath={repoPath} onOpenTask={onOpenTask} />

        {/* The repo's own docs, which had a tab of their own; task ledgers stay
          in Tasks, where each task's record already shows. */}
        <section aria-labelledby="history-docs" className="space-y-2">
          <h3 id="history-docs" className="text-[17px] font-semibold">
            Docs
          </h3>
          <Docs repoPath={repoPath} />
        </section>
      </div>
    </Page>
  );
}
