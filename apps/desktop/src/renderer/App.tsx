import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Checklist } from "@/components/Checklist";
import { Header, type View } from "@/components/Header";
import { History } from "@/components/History";
import { Home } from "@/components/Home";
import { Now } from "@/components/Now";
import { RepoMap } from "@/components/RepoMap";
import { Tasks } from "@/components/Tasks";
import { errorMessage } from "@/lib/errors";
import type { Tone } from "@/lib/now-cards";
import { applyTheme } from "@/lib/theme";

import type { NowBadges, NowFocus, RepoEntry, Theme } from "../shared/ipc";

/** The view a repo opens on. */
const DEFAULT_VIEW: View = "now";

/** What the header shares its colour with: a view, or the list of repos. */
type Screen = View | "home";
type Tones = Partial<Record<Screen, Tone>>;

/** For each screen, the function that says its colour; made once, so they're stable. */
function toneSetters(set: Dispatch<SetStateAction<Tones>>) {
  const of = (screen: Screen) => (tone: Tone) =>
    set((prev) => (prev[screen] === tone ? prev : { ...prev, [screen]: tone }));
  return {
    home: of("home"),
    now: of("now"),
    tasks: of("tasks"),
    checklist: of("checklist"),
    history: of("history"),
    map: of("map"),
  };
}

export function App() {
  // The preload exposes `window.rachetari`; if it failed to load, surface a clear
  // message instead of letting every handler throw into a blank screen.
  const bridgeReady = typeof window.rachetari !== "undefined";
  const [repos, setRepos] = useState<RepoEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(DEFAULT_VIEW);
  // The applied theme setting; drives the OS-preference listener below.
  const [theme, setTheme] = useState<Theme>("dark");
  // Views the user has opened for the current repo. A view stays mounted once
  // opened (just hidden), so switching tabs doesn't reset its state (a picked
  // task, a draft in progress, the map's place). Reset when the repo changes.
  const [opened, setOpened] = useState<Set<View>>(
    () => new Set<View>([DEFAULT_VIEW]),
  );
  // A card to open in the Tasks tab; `seq` makes asking for the same one twice count.
  const [tasksFocus, setTasksFocus] = useState<{
    id: string;
    seq: number;
  } | null>(null);
  // How many items wait on a person in each repo, from main's watchers.
  const [badges, setBadges] = useState<NowBadges>([]);
  // A Needs-you item to bring into view, and a task to open in the Tasks tab;
  // `seq` makes asking for the same one twice count.
  const [nowFocus, setNowFocus] = useState<{ id: string; seq: number } | null>(
    null,
  );
  // The checklist area to open in Health.
  const [healthFocus, setHealthFocus] = useState<{
    area: string;
    seq: number;
  } | null>(null);
  // The colour each screen opens on, which the header shares.
  const [tones, setTones] = useState<Tones>({});
  const onTone = useMemo(() => toneSetters(setTones), []);
  const focusSeq = useRef(0);
  // What a clicked notification does, renewed each render so the listener,
  // which outlives renders, acts on the repo selected now.
  const onFocusRef = useRef<(focus: NowFocus) => void>(() => undefined);
  onFocusRef.current = ({ repoPath, id }) => {
    if (selected !== repoPath) handleSelect(repoPath);
    showView("now");
    setNowFocus({ id, seq: ++focusSeq.current });
  };

  const openTask = useCallback((id: string) => {
    setTasksFocus({ id, seq: ++focusSeq.current });
    showView("tasks");
  }, []);

  function showView(next: View): void {
    setView(next);
    setOpened((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  }

  useEffect(() => {
    if (!bridgeReady) return;
    window.rachetari.repos.list().then(setRepos, (err: unknown) => {
      setError(errorMessage(err));
    });
    // Apply the saved theme as early as possible (index.html defaults to dark).
    window.rachetari.settings.load().then(
      (s) => {
        setTheme(s.theme);
        applyTheme(s.theme);
      },
      () => {
        // Settings unreadable — keep the default dark theme.
      },
    );
  }, [bridgeReady]);

  // Main reads the repo on show more often than the others.
  useEffect(() => {
    if (!bridgeReady) return;
    window.rachetari.now.select(selected).catch((err: unknown) => {
      setError(errorMessage(err));
    });
  }, [bridgeReady, selected]);

  // What waits in each repo, and a clicked notification bringing its item up.
  useEffect(() => {
    if (!bridgeReady) return;
    let active = true;
    const offBadges = window.rachetari.now.onBadges(
      (next) => active && setBadges(next),
    );
    window.rachetari.now.badges().then(
      (next) => active && setBadges(next),
      (err: unknown) => active && setError(errorMessage(err)),
    );
    const offFocus = window.rachetari.now.onFocus((focus) =>
      onFocusRef.current(focus),
    );
    return () => {
      active = false;
      offBadges();
      offFocus();
    };
  }, [bridgeReady]);

  // Re-apply "system" theme when the OS preference changes while the app is open.
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  async function handleAdd(): Promise<void> {
    setError(null);
    try {
      setRepos(await window.rachetari.repos.add());
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleRemove(path: string): Promise<void> {
    setError(null);
    try {
      setRepos(await window.rachetari.repos.remove(path));
      if (selected === path) setSelected(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  // Which opening of a repo is the latest: only its fetch may report a failure.
  const fetchSeq = useRef(0);

  function handleSelect(path: string): void {
    setSelected(path);
    setError(null);
    setView(DEFAULT_VIEW);
    setOpened(new Set<View>([DEFAULT_VIEW])); // fresh state for the new repo
    setNowFocus(null);
    setTasksFocus(null);
    setHealthFocus(null);
    setTones(({ home }) => (home ? { home } : {}));
    // Opening a repo fetches it, so the other machine's card branches appear.
    // A fetch can fail late (it may run up to its time limit): by then another
    // repo, or this one again, may have been opened, so a stale failure is dropped.
    const seq = ++fetchSeq.current;
    window.rachetari.repos.fetch(path).catch((err: unknown) => {
      if (seq !== fetchSeq.current) return;
      setError(`Couldn't fetch this repo: ${errorMessage(err)}`);
    });
  }

  const selectedRepo = repos.find((r) => r.path === selected) ?? null;

  if (!bridgeReady) {
    return (
      <div className="flex h-screen items-center justify-center p-6 text-center">
        <p className="max-w-sm text-sm text-bad" role="alert">
          The application bridge failed to load (preload error). Restart the
          app.
        </p>
      </div>
    );
  }

  const elsewhere = badges
    .filter((b) => b.repoPath !== selected)
    .reduce((n, b) => n + b.count, 0);
  const screen: Screen = selectedRepo ? view : "home";
  const panel = (id: View) => ({
    id: `panel-${id}`,
    role: "tabpanel",
    "aria-labelledby": `tab-${id}`,
    tabIndex: 0,
    hidden: view !== id,
    className: "min-h-0 flex-1 focus-visible:outline-none",
  });

  return (
    <div data-tone={tones[screen] ?? "next"} className="flex h-screen flex-col">
      <Header
        repoName={selectedRepo?.name ?? null}
        view={view}
        onSelect={showView}
        elsewhere={elsewhere}
        onAllRepos={() => setSelected(null)}
        theme={theme}
        onTheme={setTheme}
      />

      {/* relative makes main the containing block for anything absolutely
          placed inside it, like the sr-only table captions: otherwise they sit
          outside its scroll, stretch the window and give it a second scrollbar. */}
      <main className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
        {error && (
          <p
            className="tone-page mx-9 my-3 shrink-0 rounded-lg px-3.5 py-2.5 text-sm text-bad"
            role="alert"
          >
            {error}
          </p>
        )}
        {selectedRepo ? (
          // Each panel stays mounted once opened (hidden when inactive), so
          // switching tabs keeps its state; `opened` resets per repo, and key
          // starts the newly selected repo's views afresh.
          <div key={selectedRepo.path} className="contents">
            {opened.has("now") && (
              <div {...panel("now")}>
                <Now
                  repoPath={selectedRepo.path}
                  focus={nowFocus}
                  onOpenTask={openTask}
                  onOpenHealth={(area) => {
                    if (area) setHealthFocus({ area, seq: ++focusSeq.current });
                    showView("checklist");
                  }}
                  onOpenHistory={() => showView("history")}
                  onTone={onTone.now}
                />
              </div>
            )}
            {opened.has("tasks") && (
              <div {...panel("tasks")}>
                <Tasks
                  repoPath={selectedRepo.path}
                  focus={tasksFocus}
                  onOpenHistory={() => showView("history")}
                  onTone={onTone.tasks}
                />
              </div>
            )}
            {opened.has("checklist") && (
              <div {...panel("checklist")}>
                <Checklist
                  repoPath={selectedRepo.path}
                  focus={healthFocus}
                  onTone={onTone.checklist}
                />
              </div>
            )}
            {opened.has("history") && (
              <div {...panel("history")}>
                <History
                  repoPath={selectedRepo.path}
                  onOpenTask={openTask}
                  onTone={onTone.history}
                />
              </div>
            )}
            {opened.has("map") && (
              <div {...panel("map")}>
                <RepoMap repoPath={selectedRepo.path} onTone={onTone.map} />
              </div>
            )}
          </div>
        ) : (
          <Home
            repos={repos}
            onOpenRepo={handleSelect}
            onAdd={() => void handleAdd()}
            onRemove={(path) => void handleRemove(path)}
            onTone={onTone.home}
          />
        )}
      </main>
    </div>
  );
}
