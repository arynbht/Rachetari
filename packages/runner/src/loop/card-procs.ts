import type { ProcessRunner } from "../pipeline/types.js";

/** Whose process is whose: what the runner spawned, by the card it spawned it for. */
export function createCardProcs(inner: ProcessRunner) {
  const spawned = new Map<string, Set<number>>();
  const live = new Set<number>();
  const of = (cardId: string): Set<number> => {
    const known = spawned.get(cardId) ?? new Set<number>();
    spawned.set(cardId, known);
    return known;
  };
  return {
    of: (cardId: string): ReadonlySet<number> => of(cardId),
    /** Once a card is swept, what it left is on the card, and its pids may be reused. */
    forget: (cardId: string): void => of(cardId).clear(),
    ofOthers: (cardId: string): Set<number> =>
      new Set(
        [...spawned].flatMap(([id, pids]) => (id === cardId ? [] : [...pids])),
      ),
    /** What a sweep of a card's old leftovers must leave: other cards', and its own now. */
    inUse(cardId: string): Set<number> {
      return new Set([...this.ofOthers(cardId), ...live]);
    },
    runnerFor: (cardId: string): ProcessRunner => ({
      async run(spec) {
        let started: number | undefined;
        try {
          return await inner.run({
            ...spec,
            onSpawn: (pid) => {
              started = pid;
              // A reused pid is this card's now: the process that had it has ended.
              for (const pids of spawned.values()) pids.delete(pid);
              of(cardId).add(pid);
              live.add(pid);
              spec.onSpawn?.(pid);
            },
          });
        } finally {
          if (started !== undefined) live.delete(started);
        }
      },
    }),
  };
}
