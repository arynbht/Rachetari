export type Result = "held" | "broke in" | "unproven" | "not tried";

/** What one try showed. `what` is a plain sentence without a secret or anyone's data. */
export interface Outcome {
  result: Result;
  what: string;
  /** The request that shows it again, as a curl command. */
  repeat?: string | undefined;
}

export interface Finding {
  /** An id from kit/setup/attacks.md, or `keys.*` for the keyboard part. */
  id: string;
  title: string;
  result: Result;
  what: string;
  repeat: string[];
}

export const held = (what: string, repeat?: string): Outcome => ({
  result: "held",
  what,
  repeat,
});
export const brokeIn = (what: string, repeat?: string): Outcome => ({
  result: "broke in",
  what,
  repeat,
});
export const unproven = (what: string, repeat?: string): Outcome => ({
  result: "unproven",
  what,
  repeat,
});
export const notTried = (what: string): Outcome => ({
  result: "not tried",
  what,
});

/** Why something can't be tried at all: becomes `not tried` with this reason. */
export class CantTry extends Error {}

/** Runs one try; a reason it can't be done is an outcome, not a crash. */
export async function attempt(
  run: () => Promise<Outcome | Outcome[]>,
): Promise<Outcome[]> {
  try {
    return [await run()].flat();
  } catch (e) {
    if (e instanceof CantTry) return [notTried(e.message)];
    throw e;
  }
}

export async function forEachOf<T>(
  items: readonly T[],
  run: (item: T) => Promise<Outcome | Outcome[]>,
): Promise<Outcome[]> {
  const all: Outcome[] = [];
  for (const item of items) all.push(...(await attempt(() => run(item))));
  return all;
}

const WORST_FIRST: readonly Result[] = [
  "broke in",
  "unproven",
  "held",
  "not tried",
];

const SHOWN = 5;

/** A file name such as stranger.json keeps its small letter. */
const asSentence = (s: string): string =>
  s.replace(/^[a-z]+(?![\w.])/, (w) => w.charAt(0).toUpperCase() + w.slice(1));

function sentences(outcomes: readonly Outcome[]): string {
  const texts = [...new Set(outcomes.map((o) => asSentence(o.what)))];
  const more = texts.length - SHOWN;
  return [
    ...texts.slice(0, SHOWN),
    ...(more > 0 ? [`And ${more} more like it.`] : []),
  ].join(" ");
}

/**
 * One finding from every try of a check: the worst result decides. What a held or unproven
 * check could not try is said too, so "held" never covers something nobody looked at.
 */
export function settle(
  id: string,
  title: string,
  outcomes: readonly Outcome[],
): Finding {
  const result =
    WORST_FIRST.find((r) => outcomes.some((o) => o.result === r)) ??
    "not tried";
  const deciding = outcomes.filter((o) => o.result === result);
  const missed = outcomes.filter((o) => o.result === "not tried");
  const gap =
    result === "not tried" || missed.length === 0
      ? ""
      : ` Not tried: ${sentences(missed)}`;
  return {
    id,
    title,
    result,
    what: `${sentences(deciding)}${gap}`,
    repeat: [
      ...new Set(deciding.flatMap((o) => (o.repeat ? [o.repeat] : []))),
    ].slice(0, SHOWN),
  };
}
