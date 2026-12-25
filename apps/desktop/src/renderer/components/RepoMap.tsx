import { ShieldBan } from "lucide-react";
import { useEffect, useState } from "react";

import { Card } from "@/components/ui/card";
import { errorMessage } from "@/lib/errors";
import type { Tone } from "@/lib/now-cards";
import { mapSays } from "@/lib/tones";

import { MAP_PARTITION, type MapView } from "../../shared/ipc";
import { Page } from "./Page";

// The floorplan skill's map of the repo, as the static page it draws in
// floorplan/. It runs in a webview on its own session, which the main process
// fences to that directory: anything else the page asks for (the waitlist's
// "Notify me", the Ask bar, a font from the web) is cancelled and listed here.
// Its server is never started, so the parts that need one stay inert.

/**
 * The map's session, which the main process guards and only lets the map's
 * webview attach to. Spread on, since React's lint rule doesn't know webview's
 * attributes.
 */
const MAP_GUEST = { partition: MAP_PARTITION };

/** What the map asked for outside its folder, and didn't get. */
function Blocked({ urls }: { urls: string[] }) {
  return (
    <section aria-labelledby="map-blocked" className="space-y-1">
      <h3
        id="map-blocked"
        className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
      >
        <ShieldBan className="h-3.5 w-3.5" aria-hidden />
        Blocked requests ({urls.length})
      </h3>
      {urls.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          The map hasn&apos;t asked for anything outside floorplan/.
        </p>
      ) : (
        <ul
          // Scrolls when there are many, so it takes the keyboard.
          tabIndex={0}
          aria-label="Blocked requests"
          className="max-h-24 space-y-0.5 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring font-mono text-xs text-muted-foreground"
        >
          {urls.map((url, i) => (
            <li key={`${i}-${url}`} className="break-all">
              {url}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RepoMap({
  repoPath,
  onTone,
}: {
  repoPath: string;
  onTone: (tone: Tone) => void;
}) {
  const [view, setView] = useState<MapView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const unsubscribe = window.rachetari.map.onBlocked((next) => {
      if (active && next.repoPath === repoPath) setBlocked(next.urls);
    });
    window.rachetari.map.get(repoPath).then(
      (next) => active && setView(next),
      (err: unknown) => active && setError(errorMessage(err)),
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [repoPath]);

  return (
    <Page
      name="Map"
      says={mapSays(view)}
      onTone={onTone}
      width="max-w-[1440px]"
      fill
      detail={
        <p>
          The floorplan skill&apos;s map of this repository, from{" "}
          <code>floorplan/index.html</code>. It runs offline: the shell blocks
          every request it makes outside <code>floorplan/</code>.
        </p>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {error && (
          <p
            className="rounded-lg bg-bad-tint px-3.5 py-2.5 text-sm text-bad"
            role="alert"
          >
            {error}
          </p>
        )}

        {view === null && !error ? (
          <p className="text-sm text-muted-foreground">Looking for the map…</p>
        ) : view && view.url === null ? (
          <Card className="space-y-2 border-0 bg-next-tint p-4 text-sm">
            <p className="font-medium">
              No map has been drawn for this repository yet.
            </p>
            <p className="text-muted-foreground">
              The tab shows <code>floorplan/index.html</code> as soon as the
              repo has one.
            </p>
          </Card>
        ) : view?.url ? (
          <>
            <webview
              src={view.url}
              {...MAP_GUEST}
              title="Floorplan map"
              className="w-full overflow-hidden rounded-lg border border-border"
              style={{ display: "flex", flex: "1 1 0", minHeight: 0 }}
            />
            <Blocked urls={blocked} />
          </>
        ) : null}
      </div>
    </Page>
  );
}
