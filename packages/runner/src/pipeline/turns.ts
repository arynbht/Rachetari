/** Runs a job when every job before it has ended, whether or not that one worked. */
export type Turn = <T>(job: () => Promise<T>) => Promise<T>;

/**
 * What cards running side by side do one at a time. A job may take `git` while it holds
 * `deliver`, never the other way round, and never `git` inside `git`: either would wait
 * for itself.
 */
export interface Turns {
  /**
   * Anything that writes the integration branch, the main checkout, refs or the worktree
   * list, and any look at the main checkout that a merge halfway through would spoil.
   */
  git: Turn;
  /**
   * One card's whole delivery: the base merged in, the checks on the result, the merge.
   * Held through the checks, so no other card moves the base under them.
   */
  deliver: Turn;
}

export function createTurn(): Turn {
  let last: Promise<unknown> = Promise.resolve();
  return (job) => {
    const next = last.then(job);
    last = next.catch(() => undefined);
    return next;
  };
}

export const createTurns = (): Turns => ({
  git: createTurn(),
  deliver: createTurn(),
});

/** For a card that runs on its own. */
export const ALONE: Turns = { git: (job) => job(), deliver: (job) => job() };
