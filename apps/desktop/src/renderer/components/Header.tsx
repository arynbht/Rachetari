import { useRef } from "react";

import { Button } from "@/components/ui/button";

import type { Theme } from "../../shared/ipc";
import { ThemeButton } from "./ThemeButton";

export type View = "now" | "tasks" | "checklist" | "history" | "map";

/** The screens, in the order of the tabs. A repo opens on the first. */
export const TABS: { id: View; label: string }[] = [
  { id: "now", label: "Now" },
  { id: "tasks", label: "Cards" },
  { id: "checklist", label: "Health" },
  { id: "history", label: "History" },
  { id: "map", label: "Map" },
];

/** The screens as an ARIA tablist: one tab stop, and arrow keys between them. */
function TabBar({
  view,
  onSelect,
}: {
  view: View;
  onSelect: (v: View) => void;
}) {
  const refs = useRef<Partial<Record<View, HTMLButtonElement | null>>>({});

  function onKeyDown(e: React.KeyboardEvent): void {
    const i = TABS.findIndex((t) => t.id === view);
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    else return;
    e.preventDefault();
    const target = TABS[next];
    if (!target) return;
    onSelect(target.id);
    refs.current[target.id]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label="Repository views"
      onKeyDown={onKeyDown}
      className="flex shrink-0 gap-1"
    >
      {TABS.map((t) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[t.id] = el;
          }}
          type="button"
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={view === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={view === t.id ? 0 : -1}
          onClick={() => onSelect(t.id)}
          className={`rounded-md px-3 py-1.5 text-[15px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ${
            view === t.id
              ? "bg-quiet text-foreground"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Header({
  repoName,
  view,
  onSelect,
  elsewhere,
  onAllRepos,
  theme,
  onTheme,
}: {
  /** The repo on show, or null on the list of all of them. */
  repoName: string | null;
  view: View;
  onSelect: (v: View) => void;
  /** How many items wait on you in the other repos. */
  elsewhere: number;
  onAllRepos: () => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
}) {
  return (
    <header className="flex h-16 shrink-0 items-center gap-4 px-9">
      <h1 className="shrink-0 text-[21px] font-bold tracking-[-0.025em]">
        Rachetari
      </h1>
      {repoName !== null && <TabBar view={view} onSelect={onSelect} />}
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {repoName !== null && (
          <>
            <span
              title={repoName}
              className="min-w-0 truncate text-[15px] font-semibold"
            >
              {repoName}
            </span>
            <Button variant="secondary" onClick={onAllRepos}>
              All repos
              {elsewhere > 0 && (
                <span className="font-medium text-muted-foreground">
                  {elsewhere}
                  <span className="sr-only"> waiting on you elsewhere</span>
                </span>
              )}
            </Button>
          </>
        )}
        <ThemeButton theme={theme} onChange={onTheme} />
      </div>
    </header>
  );
}
