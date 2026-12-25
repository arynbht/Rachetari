// A repo's kit files: the watcher the Now hub polls with. Each tick reads a
// cheap fingerprint and reads the kit whole only when that changed (or every
// FULL_READ_EVERY ticks, to be safe). It only reads (through the file source)
// and never fetches; it tells its listener when what it read changed, or when a
// read failed.
import { stat } from "node:fs/promises";
import { join } from "node:path";

import type { DisplayBranch } from "../../shared/ipc";
import { git } from "./git-run";
import {
  displayBranch,
  type DoneCard,
  hasMap,
  type LiveCard,
  type Night,
  readBacklog,
  readDoneCards,
  readEvents,
  readLiveCards,
  readNights,
  readSkills,
  type RepoEvent,
} from "./source";
import type { Backlog, SkillRow } from "./parse";

/** Everything the shell's views show about one repo, as last read. */
export interface KitSnapshot {
  cards: LiveCard[];
  /** The branch the kit files were read from; null before the first read. */
  display: DisplayBranch | null;
  backlog: Backlog | null;
  /** The finished cards in cards/done/ on the display and default branches. */
  done: DoneCard[];
  nights: Night[];
  skills: SkillRow[];
  events: RepoEvent[];
  map: boolean;
}

export const EMPTY_SNAPSHOT: KitSnapshot = {
  cards: [],
  display: null,
  backlog: null,
  done: [],
  nights: [],
  skills: [],
  events: [],
  map: false,
};

/** Read a repo's kit files once, from the display branch read once first. */
export async function readKit(repo: string): Promise<KitSnapshot> {
  const display = await displayBranch(repo);
  const [cards, backlog, done, nights, skills, events, map] = await Promise.all(
    [
      readLiveCards(repo, display),
      readBacklog(repo, display),
      readDoneCards(repo, display),
      readNights(repo, display),
      readSkills(repo, display),
      readEvents(repo, 50, display),
      hasMap(repo),
    ],
  );
  return { cards, display, backlog, done, nights, skills, events, map };
}

/**
 * Everything readKit's answer can depend on, cheaply: every ref and HEAD (all
 * the git reads), and the two working-tree reads (the checked-out CARD.md and
 * the floorplan map). Equal fingerprints mean an equal kit.
 */
export async function kitFingerprint(repo: string): Promise<string> {
  const fileMark = (path: string) =>
    stat(join(repo, path)).then(
      (s) => `${s.size}:${s.mtimeMs}`,
      () => "none",
    );
  const [refs, head, card, map] = await Promise.all([
    git(repo, ["for-each-ref", "--format=%(objectname) %(refname)"]),
    git(repo, ["symbolic-ref", "-q", "HEAD"]).catch(() => "detached"),
    fileMark("CARD.md"),
    fileMark(join("floorplan", "index.html")),
  ]);
  return [refs, head, card, map].join("\n");
}

/** A full read every this many ticks, even when the fingerprint held. */
export const FULL_READ_EVERY = 10;

export type KitEvent =
  | { kind: "snapshot"; snapshot: KitSnapshot }
  | { kind: "error"; message: string };

export interface KitWatcher {
  /** Settles once the first read has landed (or failed). */
  ready: Promise<void>;
  stop(): Promise<void>;
}

export type WatchRepo = (
  repo: string,
  onEvent: (event: KitEvent) => void,
  options: {
    intervalMs: number;
    /** For tests; production uses kitFingerprint and readKit. */
    fingerprint?: (repo: string) => Promise<string>;
    read?: (repo: string) => Promise<KitSnapshot>;
  },
) => KitWatcher;

/**
 * Read `repo` now and check it every `intervalMs`, telling `onEvent` the first
 * read and then only what changed. A tick whose fingerprint matches the last
 * full read skips the read, except every FULL_READ_EVERY ticks. A failed read
 * is told once until it changes.
 */
export const watchRepo: WatchRepo = (
  repo,
  onEvent,
  { intervalMs, fingerprint = kitFingerprint, read = readKit },
) => {
  let stopped = false;
  let last = "";
  let lastMark: string | null = null;
  let sinceFull = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> = Promise.resolve();

  const tick = async (): Promise<void> => {
    try {
      const mark = await fingerprint(repo).catch(() => null);
      sinceFull += 1;
      if (mark !== null && mark === lastMark && sinceFull < FULL_READ_EVERY)
        return;
      sinceFull = 0;
      const snapshot = await read(repo);
      lastMark = mark;
      const said = JSON.stringify(snapshot);
      if (!stopped && said !== last) {
        last = said;
        onEvent({ kind: "snapshot", snapshot });
      }
    } catch (err) {
      lastMark = null;
      const message = err instanceof Error ? err.message : String(err);
      const said = `error:${message}`;
      if (!stopped && said !== last) {
        last = said;
        onEvent({ kind: "error", message });
      }
    }
  };

  const loop = (): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = tick().then(loop);
    }, intervalMs);
  };

  const ready = tick();
  running = ready.then(loop);

  return {
    ready,
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running.catch(() => undefined);
    },
  };
};
