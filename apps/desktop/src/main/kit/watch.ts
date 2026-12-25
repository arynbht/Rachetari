// A repo's kit files: the watcher the Now hub polls with. Each tick reads a
// cheap fingerprint and reads the kit whole only when that changed (or every
// FULL_READ_EVERY ticks, to be safe). The runner's two files change with every
// step of a run and cost little to read, so each tick reads them. It only reads
// (through the file source) and never fetches; it tells its listener when what
// it read changed, or when a read failed.
import { stat } from "node:fs/promises";
import { join } from "node:path";

import type { DisplayBranch } from "../../shared/ipc";
import type { RunView } from "../../shared/run";
import { readCardFiles } from "./card-files";
import { git } from "./git-run";
import { readRun, type RunAlive } from "./run";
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
  /** The finished cards: cards/done/, and the planned cards that landed. */
  done: DoneCard[];
  nights: Night[];
  skills: SkillRow[];
  events: RepoEvent[];
  map: boolean;
  /** The runner's current or last run, or null when there's none. */
  run: RunView | null;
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
  run: null,
};

/**
 * Read a repo's kit files once, from the display branch read once first.
 * `lastRun` is the run to keep on show if run.json can't be read just now.
 */
export async function readKit(
  repo: string,
  lastRun: RunView | null = null,
  alive?: RunAlive,
): Promise<KitSnapshot> {
  const display = await displayBranch(repo);
  const files = await readCardFiles(repo, display.ref);
  const [cards, backlog, done, nights, skills, events, map, run] =
    await Promise.all([
      readLiveCards(repo, display, files),
      readBacklog(repo, display),
      readDoneCards(repo, display, files),
      readNights(repo, display),
      readSkills(repo, display),
      readEvents(repo, 50, display),
      hasMap(repo),
      readRun(repo, lastRun, alive),
    ]);
  return { cards, display, backlog, done, nights, skills, events, map, run };
}

/**
 * Everything readKit's answer can depend on, cheaply: every ref and HEAD (all
 * the git reads), and the two working-tree reads (the checked-out CARD.md and
 * the floorplan map). Equal fingerprints mean an equal kit but for its `run`,
 * which every tick reads.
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
    read?: (
      repo: string,
      lastRun?: RunView | null,
      alive?: RunAlive,
    ) => Promise<KitSnapshot>;
    /** Whether a run still has a process; without it, run.json is believed. */
    alive?: RunAlive | undefined;
  },
) => KitWatcher;

/**
 * Read `repo` now and check it every `intervalMs`, telling `onEvent` the first
 * read and then only what changed. A tick whose fingerprint matches the last
 * full read reads only the run, except every FULL_READ_EVERY ticks. A failed
 * read is told once until it changes.
 */
export const watchRepo: WatchRepo = (
  repo,
  onEvent,
  { intervalMs, fingerprint = kitFingerprint, read = readKit, alive },
) => {
  let stopped = false;
  let last = "";
  let kit: KitSnapshot | null = null;
  let lastMark: string | null = null;
  let sinceFull = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> = Promise.resolve();

  const tell = (snapshot: KitSnapshot): void => {
    const said = JSON.stringify(snapshot);
    if (stopped || said === last) return;
    last = said;
    onEvent({ kind: "snapshot", snapshot });
  };

  const tick = async (): Promise<void> => {
    try {
      // The run first, and told at once: a full read can take seconds. Not
      // after a failed read, whose error stays until a full read works, nor
      // with a `read` given for a test, which has its own say on the run.
      if (kit && lastMark !== null && read === readKit) {
        kit = { ...kit, run: await readRun(repo, kit.run, alive) };
        tell(kit);
      }
      const mark = await fingerprint(repo).catch(() => null);
      sinceFull += 1;
      if (mark !== null && mark === lastMark && sinceFull < FULL_READ_EVERY)
        return;
      sinceFull = 0;
      kit = await read(repo, kit?.run ?? null, alive);
      lastMark = mark;
      tell(kit);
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
