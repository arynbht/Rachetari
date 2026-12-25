import { Check } from "lucide-react";

import { sectionName } from "@/lib/now-cards";

import type { NowHealth } from "../../../shared/ipc";

// The repo checklist, always in sight under the board: every area, not only
// the ones with gaps, so one that was never looked at can't be forgotten.

type Area = NonNullable<NonNullable<NowHealth["sections"]>["all"]>[number];

const gaps = (a: Area) => a.fail + a.unchecked;

function said(a: Area): string {
  if (a.na !== null) return "doesn't apply";
  if (a.pass + gaps(a) === 0) return "nothing listed yet";
  if (gaps(a) === 0) return "all passed";
  return [
    a.fail > 0 && `${a.fail} failing`,
    a.unchecked > 0 && `${a.unchecked} unchecked`,
  ]
    .filter(Boolean)
    .join(", ");
}

function AreaButton({ area, onOpen }: { area: Area; onOpen: () => void }) {
  const clear = area.na === null && area.pass > 0 && gaps(area) === 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={`${sectionName(area.name)}: ${said(area)}`}
      className="inline-flex h-7 items-center gap-1.5 rounded-md bg-secondary px-2.5 text-[13px] hover:bg-quiet focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <span className={area.na === null ? "" : "text-muted-foreground"}>
        {sectionName(area.name)}
      </span>
      <span aria-hidden className="font-semibold">
        {clear ? (
          <Check className="h-3.5 w-3.5 text-ok" />
        ) : gaps(area) > 0 ? (
          <span className={area.fail > 0 ? "text-bad" : "text-need"}>
            {gaps(area)}
          </span>
        ) : (
          <span className="font-normal text-muted-foreground">
            {area.na === null ? "empty" : "n/a"}
          </span>
        )}
      </span>
      <span className="sr-only">{said(area)}</span>
    </button>
  );
}

function Summary({ health }: { health: NowHealth }) {
  const { counts } = health;
  return (
    <>
      {health.stage ?? "No stage written yet"}, {counts.fail} failing,{" "}
      {counts.unchecked} unchecked, {counts.pass} passed
    </>
  );
}

export function HealthBar({
  health,
  onOpen,
}: {
  health: NowHealth;
  /** Opens Health, at one area when it's named. */
  onOpen: (area: string | null) => void;
}) {
  const areas = health.sections?.all ?? [];
  return (
    <section
      aria-labelledby="now-health"
      className="shrink-0 border-t border-border px-9 pb-4 pt-3"
    >
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3">
        <h3 id="now-health" className="text-[15px] font-semibold">
          Health
        </h3>
        <p className="text-sm text-muted-foreground">
          {health.hasBacklog ? (
            <Summary health={health} />
          ) : (
            <>
              No checklist yet. Run <code>/setup</code> in Claude Code to write
              one.
            </>
          )}
        </p>
        {areas.length === 0 && health.hasBacklog && (
          <button
            type="button"
            onClick={() => onOpen(null)}
            className="rounded-sm text-sm font-semibold underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            See every check
          </button>
        )}
      </div>
      {areas.length > 0 && (
        <ul aria-label="Areas to keep right" className="flex flex-wrap gap-1.5">
          {areas.map((a) => (
            <li key={a.name}>
              <AreaButton area={a} onOpen={() => onOpen(a.name)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
