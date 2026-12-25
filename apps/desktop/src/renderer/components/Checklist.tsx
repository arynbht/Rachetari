import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import type { Tone } from "@/lib/now-cards";
import { STATUS_META } from "@/lib/status";
import { healthSays } from "@/lib/tones";

import type { ChecklistStatus, ChecklistView } from "../../shared/ipc";
import { ChecklistBody, count, Subtitle, Totals } from "./ChecklistParts";
import { DisplayBranchLine } from "./DisplayBranch";
import { HealthFacts } from "./HealthFacts";
import { Page } from "./Page";
import { Ticks } from "./Ticks";

// Health: the repo checklist on the display branch — the stage and what
// decides it, and each line with its status and the check that decides it, as
// /setup last recorded them. From CHECKLIST.md it shows one row per section,
// gaps first; from BACKLOG.md's "Repo checklist" (a repo not moved yet) it
// shows the lines by stage. It changes nothing and runs no check; Reload reads
// the file again.

const ORDER: ChecklistStatus[] = ["fail", "unchecked", "pass", "n/a"];

/** Every check as a mark, the ones that need you first, over their counts. */
function Score({ view }: { view: ChecklistView }) {
  const lines = view.groups.flatMap((g) => g.lines);
  if (lines.length === 0) return null;
  return (
    <div className="space-y-2.5 pt-1.5">
      <Ticks
        counts={ORDER.map((status) => ({
          n: count(lines, status),
          fill: STATUS_META[status].fill,
        }))}
      />
      <Totals lines={lines} />
    </div>
  );
}

export function Checklist({
  repoPath,
  focus = null,
  onTone,
}: {
  repoPath: string;
  /** An area to open and bring into view, from Now; `seq` repeats it. */
  focus?: { area: string; seq: number } | null;
  onTone: (tone: Tone) => void;
}) {
  const [view, setView] = useState<ChecklistView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [alphabetical, setAlphabetical] = useState(false);

  // Counts reads, so only the latest one (a Reload, or the first read) lands.
  const loadSeq = useRef(0);

  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    const active = () => seq === loadSeq.current;
    setLoading(true);
    window.rachetari.checklist.get(repoPath).then(
      (next) => {
        if (!active()) return;
        setView(next);
        setError(null);
        setLoading(false);
      },
      (err: unknown) => {
        if (!active()) return;
        setError(errorMessage(err));
        setLoading(false);
      },
    );
    return () => {
      if (active()) loadSeq.current++;
    };
  }, [repoPath]);

  useEffect(() => load(), [load]);

  // Once per ask, and only when the sections are there to scroll to.
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef(0);
  useEffect(() => {
    if (!focus || !view || focus.seq === focused.current) return;
    focused.current = focus.seq;
    const area = root.current?.querySelector<HTMLElement>(
      `[data-section="${CSS.escape(focus.area)}"]`,
    );
    area?.scrollIntoView({ block: "start" });
    area?.querySelector("button")?.focus({ preventScroll: true });
  }, [focus, view]);

  const hasChecklist = Boolean(view && (view.groups.length > 0 || view.stage));
  const bySection = view?.source === "CHECKLIST.md";

  return (
    <Page
      name="Health"
      says={healthSays(view)}
      onTone={onTone}
      about={<DisplayBranchLine display={view?.display} />}
      detail={view && <Score view={view} />}
      aside={
        <Button variant="secondary" onClick={() => load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Reload
        </Button>
      }
    >
      <div ref={root} className="space-y-6">
        <Subtitle
          view={view}
          bySection={bySection}
          hasChecklist={hasChecklist}
        />
        {error && (
          <p
            className="rounded-lg bg-bad-tint px-3.5 py-2.5 text-sm text-bad"
            role="alert"
          >
            {error}
          </p>
        )}

        <ChecklistBody
          view={view}
          loading={loading}
          hasChecklist={hasChecklist}
          alphabetical={alphabetical}
          focus={focus}
          onToggleAlphabetical={() => setAlphabetical((v) => !v)}
        />

        <HealthFacts repoPath={repoPath} />
      </div>
    </Page>
  );
}
