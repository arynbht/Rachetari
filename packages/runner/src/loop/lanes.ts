import type { CardState, StopReason } from "./types.js";

/** The most cards a run works on at once (SCOPE.md, "Limits"). */
export const MAX_LANES = 3;

/** A path's folders and name, lower case since Windows reads `Src/A.ts` as `src/a.ts`. */
const parts = (path: string): string[] =>
  path
    .replaceAll("\\", "/")
    .toLowerCase()
    .split("/")
    .filter((p) => p !== "" && p !== ".");

/**
 * The part of a "Files in scope" entry that is certain: a file or folder whole, a glob up
 * to its first folder with a wildcard. Empty when nothing is, so it covers everything.
 */
function certainPart(entry: string): string[] {
  const all = parts(entry);
  if (entry.trim().startsWith("!") || all.includes("..")) return [];
  if (!/[*?{[]/.test(entry)) return all;
  const wild = all.findIndex((p) => /[*?{}[\]()!+@|]/.test(p));
  return wild === -1 ? all : all.slice(0, wild);
}

/**
 * Whether two cards' "Files in scope" could name the same file. When unsure they do: two
 * globs in one folder overlap whatever they match, and so does a card that names nothing.
 */
export function scopesOverlap(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length === 0 || b.length === 0) return true;
  const inside = b.map(certainPart);
  return a.map(certainPart).some((x) =>
    inside.some((y) => {
      const shared = Math.min(x.length, y.length);
      return x.slice(0, shared).every((part, i) => part === y[i]);
    }),
  );
}

/**
 * What starting a card came to: its work to run in a lane, nothing to do (`skip`), not
 * now (`wait`, only while another card is going), or the run's end.
 */
export type Begun =
  | "skip"
  | "wait"
  | { stop: StopReason }
  | { work: () => Promise<{ stop?: StopReason }> };

export interface LaneRules {
  lanes: number;
  /** Whether a card may run beside the ones going. */
  fits(cs: CardState, going: readonly CardState[]): boolean;
  /** Everything before the card's work. Called for one card at a time. */
  begin(cs: CardState, going: readonly CardState[]): Promise<Begun>;
  /** How long a card that has to wait does so, when no other card ends first. */
  pause(): Promise<void>;
}

/**
 * Takes each card once, in order, in up to `lanes` lanes: a card that can't run beside
 * the ones going lets the next that can go first. With no card going the first one left
 * is taken whatever its rules, so one lane is the plain order. A stop or an error starts
 * nothing more, and the cards going run to their own end before it is passed on. A stop
 * from a card's work (the usage limit) outranks one from the budget: it left work open.
 */
export async function runInLanes(
  cards: readonly CardState[],
  rules: LaneRules,
): Promise<StopReason | undefined> {
  const left = [...cards];
  const going = new Map<CardState, Promise<void>>();
  const ended: { stop?: StopReason; errors: unknown[] } = { errors: [] };
  const over = () => ended.stop !== undefined || ended.errors.length > 0;
  const oneEnds = () =>
    going.size > 0 ? Promise.race(going.values()) : Promise.resolve();
  const start = (
    cs: CardState,
    work: () => Promise<{ stop?: StopReason }>,
  ): void => {
    const running = work()
      .then(({ stop }) => {
        if (stop && !ended.stop) ended.stop = stop;
      })
      .catch((e: unknown) => void ended.errors.push(e))
      .finally(() => going.delete(cs));
    going.set(cs, running);
  };
  const next = (beside: CardState[]): CardState | undefined => {
    if (beside.length === 0) return left[0];
    return beside.length < rules.lanes
      ? left.find((cs) => rules.fits(cs, beside))
      : undefined;
  };

  let budget: StopReason | undefined;
  while (left.length > 0 && !budget && !over()) {
    const beside = [...going.keys()];
    const cs = next(beside);
    if (!cs) {
      await oneEnds();
      continue;
    }
    let begun: Begun;
    try {
      begun = await rules.begin(cs, beside);
    } catch (e) {
      ended.errors.push(e);
      break;
    }
    if (begun === "wait") {
      await Promise.race([oneEnds(), rules.pause()]);
      continue;
    }
    if (over()) break;
    left.splice(left.indexOf(cs), 1);
    if (begun === "skip") continue;
    if ("stop" in begun) budget = begun.stop;
    else start(cs, begun.work);
  }
  await Promise.all(going.values());
  if (ended.errors.length > 0) throw ended.errors[0];
  return ended.stop ?? budget;
}
