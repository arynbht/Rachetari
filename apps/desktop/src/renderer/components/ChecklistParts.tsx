import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { sectionName } from "@/lib/now-cards";
import { STATUS_META } from "@/lib/status";

import type { ChecklistView } from "../../shared/ipc";
import { Inline } from "./Inline";

// The pieces of Checklist: totals, line row, section and group cards, and the
// parts of the page they sit in.

type Line = ChecklistView["groups"][number]["lines"][number];
type Group = ChecklistView["groups"][number];

export const count = (lines: Line[], status: Line["status"]) =>
  lines.filter((l) => l.status === status).length;

/** The recorded totals, labelled so they read without the colours. */
export function Totals({ lines }: { lines: Line[] }) {
  const items: [string, number, string | null][] = [
    ["Pass", count(lines, "pass"), STATUS_META.pass.fill],
    ["Fail", count(lines, "fail"), STATUS_META.fail.fill],
    ["Unchecked", count(lines, "unchecked"), STATUS_META.unchecked.fill],
    ["N/A", count(lines, "n/a"), STATUS_META["n/a"].fill],
    ["Total", lines.length, null],
  ];
  return (
    <dl
      aria-label="Checklist totals"
      className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] tabular-nums"
    >
      {items.map(([label, n, fill]) => (
        <div key={label} className="flex items-center gap-1.5">
          {fill && (
            <span aria-hidden className={`h-3 w-1.5 rounded-full ${fill}`} />
          )}
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold">{n}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A check as CHECKLIST.md writes it: prose, with its `code spans` as code. */
export function CheckText({ check }: { check: string }) {
  if (!check.includes("`")) return <>{check}</>;
  return (
    <>
      {check
        .split("`")
        .map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part))}
    </>
  );
}

export function LineRow({
  line,
  markdown = false,
}: {
  line: Line;
  /** The check is Markdown (CHECKLIST.md): show its code spans as code. */
  markdown?: boolean;
}) {
  const meta = STATUS_META[line.status];
  return (
    <li className="border-t border-foreground/10 px-4 py-2">
      <div className="flex items-center gap-3">
        <meta.Icon
          className={`h-4 w-4 shrink-0 ${meta.text}`}
          strokeWidth={2.5}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">
            {line.text}
            {line.isNew && (
              <span className="ml-2 rounded border border-run/50 px-1 text-[11px] font-normal text-run">
                new
              </span>
            )}
          </span>
          <span className="block break-words text-xs text-muted-foreground">
            {line.id && (
              <code className="mr-2 text-foreground/80">{line.id}</code>
            )}
            {line.check ? (
              <>
                check:{" "}
                {markdown ? (
                  <CheckText check={line.check} />
                ) : (
                  <code>{line.check}</code>
                )}
              </>
            ) : (
              "no check named"
            )}
          </span>
        </span>
        {line.stage && (
          <span className="shrink-0 rounded bg-background/60 px-1.5 text-[11px] text-muted-foreground">
            {line.stage}
          </span>
        )}
        <span
          className={`w-16 shrink-0 text-right text-xs font-semibold ${meta.text}`}
        >
          {meta.label}
        </span>
      </div>
    </li>
  );
}

/** A section's gaps: its failing and unchecked lines. */
export const gapsOf = (group: Group) =>
  count(group.lines, "fail") + count(group.lines, "unchecked");

/** Most gaps first; ties: more fails, then A to Z. */
export function byGaps(a: Group, b: Group): number {
  return (
    gapsOf(b) - gapsOf(a) ||
    count(b.lines, "fail") - count(a.lines, "fail") ||
    a.name.localeCompare(b.name)
  );
}

const SECTION_COLUMNS: Line["status"][] = ["pass", "fail", "unchecked", "n/a"];
const SECTION_GRID =
  "grid w-full grid-cols-[1rem_minmax(0,1fr)_repeat(4,5.5rem)] items-center gap-x-3 px-3.5 py-3 text-left text-[15px]";

/** One section of CHECKLIST.md: its counts in labelled columns, or why it's greyed. */
export function SectionHeader({
  group,
  open,
  onToggle,
}: {
  group: Group;
  open: boolean;
  onToggle: () => void;
}) {
  if (group.na !== null || group.lines.length === 0)
    return (
      <h4 className={SECTION_GRID}>
        <span aria-hidden />
        <span className="font-semibold">{sectionName(group.name)}</span>
        <span className="col-span-4 text-xs">
          {group.na !== null ? `n/a: ${group.na}` : "not assessed"}
        </span>
      </h4>
    );
  return (
    <h4>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={SECTION_GRID}
      >
        {open ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground" />
        )}
        <span className="truncate font-semibold">
          {sectionName(group.name)}
        </span>
        {SECTION_COLUMNS.map((status) => {
          const n = count(group.lines, status);
          return (
            <span
              key={status}
              className={`text-right text-xs tabular-nums ${n > 0 ? STATUS_META[status].text : "text-muted-foreground"}`}
            >
              <span className={n > 0 ? "font-semibold" : undefined}>{n}</span>{" "}
              {status === "n/a"
                ? "n/a"
                : STATUS_META[status].label.toLowerCase()}
            </span>
          );
        })}
      </button>
    </h4>
  );
}

/** An area in the colour of its worst check. */
function areaTint(group: Group): string {
  if (count(group.lines, "fail") > 0) return "bg-bad-tint";
  return count(group.lines, "unchecked") > 0 ? "bg-need-tint" : "bg-ok-tint";
}

export function GroupCard({
  group,
  bySection = false,
  startOpen,
  children,
}: {
  group: Group;
  /** A CHECKLIST.md section: counts in columns, greyed when n/a or empty. */
  bySection?: boolean;
  /** Open whatever its gaps are: it was asked for. */
  startOpen: boolean;
  children: React.ReactNode;
}) {
  const gaps = gapsOf(group);
  const [open, setOpen] = useState(startOpen || gaps > 0);
  if (bySection) {
    const state =
      group.na !== null
        ? "n/a"
        : group.lines.length === 0
          ? "empty"
          : open
            ? "open"
            : "closed";
    const greyed = state === "n/a" || state === "empty";
    return (
      <Card
        data-section={group.name}
        data-state={state}
        className={`border-0 ${greyed ? "bg-next-tint text-muted-foreground" : areaTint(group)}`}
      >
        <SectionHeader
          group={group}
          open={open}
          onToggle={() => setOpen((v) => !v)}
        />
        {open && !greyed && <ul>{children}</ul>}
      </Card>
    );
  }
  return (
    <Card className={`border-0 ${areaTint(group)}`}>
      <h4>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex w-full items-center gap-3 p-3 text-left text-sm"
        >
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
          )}
          <span className="flex-1 font-medium">{group.name}</span>
          <span className="text-xs tabular-nums text-muted-foreground">
            {count(group.lines, "pass")} pass
            {count(group.lines, "fail") > 0 &&
              ` · ${count(group.lines, "fail")} fail`}
            {count(group.lines, "unchecked") > 0 &&
              ` · ${count(group.lines, "unchecked")} unchecked`}
          </span>
        </button>
      </h4>
      {open && <ul>{children}</ul>}
    </Card>
  );
}

/** The line under the title: where the checklist comes from. */
export function Subtitle({
  view,
  bySection,
  hasChecklist,
}: {
  view: ChecklistView | null;
  bySection: boolean;
  hasChecklist: boolean;
}) {
  const setup = `last /setup ${view?.lastSetup ?? "not recorded"}`;
  const text = bySection
    ? `What must stay true for this repo, from CHECKLIST.md · ${setup}`
    : hasChecklist
      ? `What must stay true for this repo, from "Repo checklist" in BACKLOG.md · ${setup}`
      : 'What must stay true for this repo, from "Repo checklist" in BACKLOG.md.';
  return <p className="text-sm text-muted-foreground">{text}</p>;
}

/** The stage and what decides it. */
function StageSection({ view }: { view: ChecklistView }) {
  return (
    <section aria-labelledby="checklist-stage" className="space-y-2">
      <h3 id="checklist-stage" className="text-[17px] font-semibold">
        Stage
      </h3>
      <div className="space-y-1">
        <p className="text-[22px] font-bold leading-tight tracking-[-0.012em]">
          {view.stage ?? "No stage written"}
        </p>
        {view.stageWhy && (
          <p className="text-sm text-muted-foreground">
            What decides it: <Inline text={view.stageWhy} />
          </p>
        )}
      </div>
    </section>
  );
}

/** What the rows are, and in CHECKLIST.md mode the order toggle. */
function LinesHeader({
  bySection,
  alphabetical,
  onToggleAlphabetical,
}: {
  bySection: boolean;
  alphabetical: boolean;
  onToggleAlphabetical: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 id="checklist-lines" className="text-[17px] font-semibold">
        {bySection ? "Sections" : "Lines by stage"}
      </h3>
      {bySection ? (
        <Button
          variant="secondary"
          size="sm"
          aria-pressed={alphabetical}
          onClick={onToggleAlphabetical}
        >
          Alphabetical
        </Button>
      ) : null}
    </div>
  );
}

type Focus = { area: string; seq: number } | null;

/** The sections (or stage groups) with their lines. */
function LinesSection({
  view,
  focus,
  alphabetical,
  onToggleAlphabetical,
}: {
  view: ChecklistView;
  focus: Focus;
  alphabetical: boolean;
  onToggleAlphabetical: () => void;
}) {
  const bySection = view.source === "CHECKLIST.md";
  const groups = bySection
    ? [...view.groups].sort(
        alphabetical ? (a, b) => a.name.localeCompare(b.name) : byGaps,
      )
    : view.groups;
  return (
    <section aria-labelledby="checklist-lines" className="space-y-2">
      <LinesHeader
        bySection={bySection}
        alphabetical={alphabetical}
        onToggleAlphabetical={onToggleAlphabetical}
      />
      <div className="space-y-2">
        {groups.map((group) => (
          <GroupCard
            key={`${group.name}#${focus?.area === group.name ? focus.seq : 0}`}
            group={group}
            bySection={bySection}
            startOpen={focus?.area === group.name}
          >
            {group.lines.map((line, i) => (
              <LineRow
                key={`${line.id ?? ""}#${line.status}#${line.text}#${i}`}
                line={line}
                markdown={bySection}
              />
            ))}
          </GroupCard>
        ))}
      </div>
    </section>
  );
}

/** What the page shows below the title: a note, or the stage and the lines. */
export function ChecklistBody({
  view,
  loading,
  hasChecklist,
  alphabetical,
  focus,
  onToggleAlphabetical,
}: {
  view: ChecklistView | null;
  loading: boolean;
  hasChecklist: boolean;
  alphabetical: boolean;
  focus: Focus;
  onToggleAlphabetical: () => void;
}) {
  if (!view)
    return (
      loading && (
        <p className="text-sm text-muted-foreground">Reading the backlog…</p>
      )
    );
  if (!view.hasBacklog)
    return (
      <p className="text-sm text-muted-foreground">
        There&apos;s no BACKLOG.md on{" "}
        {view.display?.name ?? "the default branch"} yet. Run{" "}
        <code>/setup</code> in Claude Code to write the checklist and state the
        stage.
      </p>
    );
  if (!hasChecklist)
    return (
      <p className="text-sm text-muted-foreground">
        BACKLOG.md has no &quot;Repo checklist&quot; yet. Run{" "}
        <code>/setup</code> in Claude Code to draft one.
      </p>
    );
  return (
    <>
      <StageSection view={view} />
      <LinesSection
        view={view}
        focus={focus}
        alphabetical={alphabetical}
        onToggleAlphabetical={onToggleAlphabetical}
      />
    </>
  );
}
