import { FolderPlus, RefreshCw, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { errorMessage } from "@/lib/errors";
import { sectionName, type Tone } from "@/lib/now-cards";
import { FILL, homeSays, repoTone } from "@/lib/tones";

import type {
  HomeRepo,
  HomeView,
  NeedsYouItem,
  RepoEntry,
} from "../../shared/ipc";
import { Page } from "./Page";

// Home: the landing view before a repo is picked, one card per registered
// repo. Each says which cards are live and who holds them, what needs the
// owner, the stage the checklist puts it at and its section with the most
// gaps, and how its last night went, all read by main from the repo's kit
// files. Everything follows the Now watchers as they change. Nothing here
// acts: opening a repo is where things get done.

const KIND_LABEL: Record<NeedsYouItem["kind"], string> = {
  approve: "Card to approve",
  question: "Question to answer",
  held: "Held overnight",
  "run-held": "Held by the runner",
  merge: "PR waiting to merge",
  unreadable: "Card can't be read",
};

/** The first few things a repo waits on; its Now view has the rest. */
const NEEDS_SHOWN = 3;

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="font-semibold">{label}</dt>
      <dd className="space-y-0.5">{children}</dd>
    </div>
  );
}

/**
 * The checklist section with the most gaps, beside the stage: only a
 * CHECKLIST.md checklist has sections; BACKLOG.md's is by stage.
 */
function MostGaps({ now }: { now: HomeRepo["now"] }) {
  const sections = now.health.sections ?? null;
  if (!now.ready) return <p className="text-muted-foreground">Reading…</p>;
  if (!now.health.hasBacklog)
    return <p className="text-muted-foreground">no checklist yet</p>;
  if (!sections)
    return (
      <p className="text-muted-foreground">
        no sections yet: the checklist is in BACKLOG.md
      </p>
    );
  const worst = sections.worst;
  if (!worst) return <p className="text-muted-foreground">no gaps</p>;
  return (
    <p className="tabular-nums">
      <span className="font-medium">{sectionName(worst.name)}</span>
      <span className={worst.fail > 0 ? "text-bad" : undefined}>
        {" "}
        · {worst.fail} failing
      </span>
      <span className={worst.unchecked > 0 ? "text-need" : undefined}>
        {" "}
        · {worst.unchecked} unchecked
      </span>
    </p>
  );
}

/** The repo's name, which opens it, with how much waits there. */
function RepoHead({
  repo,
  titleId,
  onOpen,
  onRemove,
}: {
  repo: HomeRepo;
  titleId: string;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const waiting = repo.now.needsYou.length;
  return (
    <div className="flex items-start justify-between gap-2">
      <h3 className="min-w-0 flex-1">
        <button
          type="button"
          onClick={onOpen}
          title={`Open ${repo.name}`}
          className="flex w-full items-baseline gap-2.5 rounded-md text-left text-[22px] font-bold tracking-[-0.012em] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span id={titleId} className="truncate">
            {repo.name}
          </span>
          {waiting > 0 && (
            <span
              data-tone="need"
              className="shrink-0 rounded-md px-2 py-0.5 text-sm font-semibold tracking-normal"
            >
              {waiting}
              <span className="sr-only"> waiting on you</span>
            </span>
          )}
        </button>
        <span className="block truncate text-xs font-normal text-muted-foreground">
          {repo.repoPath}
        </span>
      </h3>
      <Button
        size="icon"
        variant="ghost"
        onClick={onRemove}
        aria-label={`Remove ${repo.name}`}
        title="Take this repo off the list. Its files stay."
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}

function RepoCard({
  repo,
  onOpen,
  onRemove,
}: {
  repo: HomeRepo;
  onOpen: () => void;
  onRemove: () => void;
}) {
  const titleId = useId();
  const now = repo.now;
  const night = now.health.lastNight;
  return (
    <Card
      className={`space-y-4 border-0 p-5 ${now.error ? "bg-bad-tint" : FILL[repoTone(repo)]}`}
      role="article"
      aria-labelledby={titleId}
    >
      <RepoHead
        repo={repo}
        titleId={titleId}
        onOpen={onOpen}
        onRemove={onRemove}
      />

      {now.error && (
        <p className="text-xs text-bad" role="alert">
          {now.error}
        </p>
      )}

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <Fact label="Live cards">
          {!now.ready ? (
            <p className="text-muted-foreground">Reading…</p>
          ) : now.cards.length === 0 ? (
            <p className="text-muted-foreground">no live cards</p>
          ) : (
            <ul>
              {now.cards.map((c) => (
                <li key={c.branch}>
                  {c.id} · {c.status} · {c.heldBy ?? "nobody"}
                </li>
              ))}
            </ul>
          )}
        </Fact>
        <Fact label="Needs you">
          {!now.ready ? (
            <p className="text-muted-foreground">Reading…</p>
          ) : now.needsYou.length === 0 ? (
            <p className="text-muted-foreground">nothing waiting</p>
          ) : (
            <>
              <ul>
                {now.needsYou.slice(0, NEEDS_SHOWN).map((n) => (
                  <li key={`${n.id}#${n.kind}`}>
                    <span className="font-medium text-need">
                      {KIND_LABEL[n.kind]}: {n.id}
                    </span>
                    <span className="text-muted-foreground"> · {n.why}</span>
                  </li>
                ))}
              </ul>
              {now.needsYou.length > NEEDS_SHOWN && (
                <p className="text-muted-foreground">
                  and {now.needsYou.length - NEEDS_SHOWN} more
                </p>
              )}
            </>
          )}
        </Fact>
        <Fact label="Stage">
          {!now.ready ? (
            <p className="text-muted-foreground">Reading…</p>
          ) : now.health.hasBacklog ? (
            <p>{now.health.stage ?? "no stage written yet"}</p>
          ) : (
            <p className="text-muted-foreground">
              no BACKLOG.md yet: run <code>/setup</code>
            </p>
          )}
        </Fact>
        <Fact label="Most gaps">
          <MostGaps now={now} />
        </Fact>
        <Fact label="Last night">
          {!now.ready ? (
            <p className="text-muted-foreground">Reading…</p>
          ) : night ? (
            <p>
              {night.date} · {night.merged} merged · {night.held} held
            </p>
          ) : (
            <p className="text-muted-foreground">no night report yet</p>
          )}
        </Fact>
      </dl>
    </Card>
  );
}

function Totals({ repos }: { repos: HomeRepo[] }) {
  const live = repos.reduce((n, r) => n + r.now.cards.length, 0);
  const waiting = repos.reduce((n, r) => n + r.now.needsYou.length, 0);
  return (
    <p>
      {repos.length} {repos.length === 1 ? "repository" : "repositories"} ·{" "}
      {live} live {live === 1 ? "card" : "cards"} · {waiting} waiting on you
    </p>
  );
}

function HomeActions({
  loading,
  onRefresh,
  onAdd,
}: {
  loading: boolean;
  /** Null while there's nothing to read again. */
  onRefresh: (() => void) | null;
  onAdd: () => void;
}) {
  return (
    <div className="flex gap-2">
      {onRefresh && (
        <Button variant="secondary" disabled={loading} onClick={onRefresh}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      )}
      <Button onClick={onAdd}>
        <FolderPlus className="h-4 w-4" aria-hidden />
        Add a repo
      </Button>
    </div>
  );
}

export function Home({
  repos,
  onOpenRepo,
  onAdd,
  onRemove,
  onTone,
}: {
  /** The registered repos: Home reads again when they change. */
  repos: RepoEntry[];
  onOpenRepo: (repoPath: string) => void;
  onAdd: () => void;
  onRemove: (repoPath: string) => void;
  onTone: (tone: Tone) => void;
}) {
  const [view, setView] = useState<HomeView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const listKey = repos.map((r) => r.path).join("\n");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setView(await window.rachetari.home.get());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, listKey]);

  // Each repo follows its watcher between reads.
  useEffect(() => {
    return window.rachetari.now.onUpdate((state) =>
      setView((prev) =>
        prev
          ? {
              repos: prev.repos.map((r) =>
                r.repoPath === state.repoPath ? { ...r, now: state } : r,
              ),
            }
          : prev,
      ),
    );
  }, []);

  return (
    <Page
      name="All repos"
      says={homeSays(view?.repos ?? null, repos.length)}
      onTone={onTone}
      detail={
        view && view.repos.length > 0 ? <Totals repos={view.repos} /> : null
      }
      aside={
        <HomeActions
          loading={loading}
          onRefresh={repos.length > 0 ? () => void load() : null}
          onAdd={onAdd}
        />
      }
    >
      <div className="space-y-5">
        {error && (
          <p className="text-sm text-bad" role="alert">
            {error}
          </p>
        )}

        {repos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No repositories yet. Add a local folder to get started.
          </p>
        ) : loading && !view ? (
          <p className="text-sm text-muted-foreground">Reading the repos…</p>
        ) : view ? (
          <div className="space-y-3">
            {view.repos.map((repo) => (
              <RepoCard
                key={repo.repoPath}
                repo={repo}
                onOpen={() => onOpenRepo(repo.repoPath)}
                onRemove={() => onRemove(repo.repoPath)}
              />
            ))}
          </div>
        ) : null}
      </div>
    </Page>
  );
}
