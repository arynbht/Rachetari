import { fakeGit, fakePipelineDeps, fakeProc } from "../pipeline/fakes.js";
import type { CardRunResult, Outcome, RunEvent } from "../pipeline/types.js";
import type { PreflightInput, PreflightReport } from "../preflight/types.js";
import type {
  LoopCard,
  LoopDeps,
  LoopInput,
  RunSummary,
  StateStore,
} from "./types.js";

/** A clock that moves only when nothing else can, straight to the next thing due. */
export function fakeClock() {
  let now = 0;
  const due: Array<{ at: number; fire: () => void }> = [];
  const settle = () => new Promise<void>((r) => setImmediate(r));
  return {
    now: () => now,
    sleep: (ms: number) =>
      new Promise<void>((fire) => void due.push({ at: now + ms, fire })),
    async run<T>(work: Promise<T>): Promise<T> {
      let done = false;
      work.then(
        () => (done = true),
        () => (done = true),
      );
      for (;;) {
        await settle();
        if (done) return work;
        due.sort((a, b) => a.at - b.at);
        const at = due[0]?.at;
        if (at === undefined)
          throw new Error("nothing is due and the run has not ended");
        now = at;
        // Everything due at this moment, together: that is how two cards end at once.
        while (due[0]?.at === at) due.shift()?.fire();
      }
    },
  };
}

export const MIN = 60_000;
export const merged: Outcome = { kind: "merged", sha: "m1" };

/** A card that touches only its own folder, unless told otherwise. */
export const laneCard = (
  id: string,
  over: Partial<LoopCard> = {},
): LoopCard => ({
  cardId: id,
  cardPath: `cards/${id}.md`,
  cardText: `card ${id}`,
  filesInScope: [`src/${id}/`],
  gate: "low",
  ...over,
});

export interface Span {
  id: string;
  from: number;
  to: number;
}

/** Whether two spans share any time. */
export const together = (a: Span | undefined, b: Span | undefined): boolean =>
  a !== undefined && b !== undefined && a.from < b.to && b.from < a.to;

/** The most of these going at one moment. */
export const mostAtOnce = (spans: Span[]): number =>
  Math.max(
    0,
    ...spans.map(
      (s) => spans.filter((o) => o.from <= s.from && s.from < o.to).length,
    ),
  );

/** A run loop on a fake clock whose cards take `minutes` each and end as `outcomes` says. */
export function laneWorld(
  o: {
    minutes?: Record<string, number>;
    outcomes?: Record<string, Outcome>;
    preflight?: (i: PreflightInput) => PreflightReport;
  } = {},
) {
  const clock = fakeClock();
  const { git, calls } = fakeGit([
    [
      (a) => a[0] === "rev-parse" && a.includes("--quiet"),
      { code: 1, stdout: "" },
    ],
    [(a) => a[0] === "rev-parse", { stdout: "tip\n" }],
    [(a) => a[0] === "rev-list", { stdout: "0\n" }],
    [(a) => a[0] === "diff", { stdout: "90\t10\tsrc/a.ts\n" }],
  ]);
  const files = new Map<string, string>();
  let writing = 0;
  const overlappingWrites: string[] = [];
  const store: StateStore = {
    async writeAtomic(p, t) {
      if (writing > 0) overlappingWrites.push(p);
      writing += 1;
      for (let i = 0; i < 9; i++) await Promise.resolve();
      files.set(p, t);
      writing -= 1;
    },
    readText: (p) => Promise.resolve(files.get(p)),
  };
  const spans: Span[] = [];
  const work = async (id: string): Promise<Span> => {
    const span = { id, from: clock.now(), to: Infinity };
    spans.push(span);
    await clock.sleep((o.minutes?.[id] ?? 10) * MIN);
    span.to = clock.now();
    return span;
  };
  const resultOf = (cardId: string): CardRunResult => ({
    cardId,
    outcome: o.outcomes?.[cardId] ?? merged,
    agents: [],
    fixRounds: 0,
    startedAt: 0,
    endedAt: 1,
  });
  const usages: PreflightInput["usage"][] = [];
  const events: RunEvent[] = [];
  const deps: LoopDeps = {
    pipeline: fakePipelineDeps(git, fakeProc(() => ({})).proc, {
      now: clock.now,
    }),
    preflight: undefined as never,
    store,
    emit: (e) => events.push(e),
    wait: clock.sleep,
    runCardFn: async (_d, i) => {
      await work(i.cardId);
      return resultOf(i.cardId);
    },
    preflightFn: (i) => {
      usages.push(i.usage);
      return Promise.resolve(o.preflight?.(i) ?? { ok: true, results: [] });
    },
  };
  return {
    clock,
    deps,
    calls,
    files,
    spans,
    events,
    usages,
    overlappingWrites,
    work,
    resultOf,
    span: (id: string) => spans.find((s) => s.id === id),
    order: () => spans.map((s) => s.id),
  };
}

export const laneInput = (
  cards: LoopCard[],
  over: Partial<LoopInput> = {},
): LoopInput => ({
  repoPath: "/r/app",
  rachetariJsonPath: "/r/app/rachetari.json",
  cards,
  config: { riskPaths: {}, review: "per-card" },
  ...over,
});

/** Each card's outcome in the run's own word for it. */
export const ends = (sum: RunSummary): string[] =>
  sum.cards.map(({ outcome: o }) => (o.kind === "held" ? o.reason : o.kind));
