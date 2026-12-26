import { fileKind, readDesign } from "./read-file.js";
import type { Fact, Kind } from "./scan.js";

export interface DesignFile {
  path: string;
  before: string;
  after: string;
}

/**
 * Both versions of each file in a patch made with full context (`-U` with a huge number).
 * Binary files, mode changes and bare renames have no hunk and are left out. Pure.
 */
export function filesOfPatch(patch: string): DesignFile[] {
  const files: DesignFile[] = [];
  let before: string[] = [];
  let after: string[] = [];
  let old = "";
  let path = "";
  let inHunk = false;
  const named = (line: string) =>
    line
      .slice(4)
      .replace(/^"|"$|\t$/g, "")
      .replace(/^[ab]\//, "");
  const end = () => {
    if (inHunk)
      files.push({ path, before: before.join("\n"), after: after.join("\n") });
    [before, after, inHunk] = [[], [], false];
  };
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) end();
    else if (line.startsWith("@@ ")) inHunk = true;
    else if (!inHunk) {
      if (line.startsWith("--- ")) old = named(line);
      else if (line.startsWith("+++ "))
        path = named(line) === "/dev/null" ? old : named(line);
    } else if (line.startsWith("+")) after.push(line.slice(1));
    else if (line.startsWith("-")) before.push(line.slice(1));
    else if (line.startsWith(" ") || line === "") {
      before.push(line.slice(1));
      after.push(line.slice(1));
    }
  }
  end();
  return files;
}

type DesignKind = Exclude<Kind, "colour">;

/**
 * How many different things of a kind must be new, or gone, before the kind counts as
 * changed: a tenth of what the changed files had, between these two numbers. The low end
 * lets a small page through and stops a tweak or two; the high end keeps one page of a
 * big app from being measured against all of its styles. The same edit in twenty places
 * is one. Shape has few values in any design (a radius, a border, a shadow), so two will
 * do; one moved element changes two or three pairs, so markup takes three edits.
 */
const NEEDED: Record<DesignKind, readonly [number, number]> = {
  layout: [3, 8],
  markup: [6, 16],
  type: [3, 8],
  spacing: [3, 8],
  shape: [2, 6],
};
const KINDS = Object.keys(NEEDED) as DesignKind[];
const NAMES: Record<DesignKind, string> = {
  layout: "layout",
  markup: "page structure",
  type: "type",
  spacing: "spacing",
  shape: "shape (corners, borders, shadows)",
};

export interface KindChange {
  /** Different things there are more of now, and fewer of. */
  added: string[];
  removed: string[];
  /** Different things of this kind before the change. */
  had: number;
  changed: boolean;
  /** Changed, with enough of the old gone too: half as many things, all for markup. */
  replaced: boolean;
}

export interface DesignChange {
  redesigned: boolean;
  /** Different colour declarations and classes that are new. */
  colours: number;
  kinds: Record<DesignKind, KindChange>;
}

const count = (facts: Fact[]): Map<string, number> => {
  const n = new Map<string, number>();
  for (const f of facts) n.set(f.key, (n.get(f.key) ?? 0) + 1);
  return n;
};

/** The keys `a` has more of than `b`. */
const more = (a: Map<string, number>, b: Map<string, number>): string[] =>
  [...a].filter(([k, n]) => n > (b.get(k) ?? 0)).map(([k]) => k);

const VAR = /var\(\s*(--[\w-]+)[^()]*\)|(\$[\w-]+)/g;

/** A key with each token it uses replaced by the token's value, for the tokens known. */
function resolver(facts: Fact[]): (key: string) => string {
  const values = new Map<string, string>();
  for (const f of facts)
    if (f.defines && f.value !== undefined && !values.has(f.defines))
      values.set(f.defines, f.value);
  return (key) =>
    key.replace(VAR, (all, a?: string, b?: string) => {
      return values.get(a ?? b ?? "") ?? all;
    });
}

/**
 * What one kind gained and lost. Giving an old value a name (`16px` to `var(--space-4)`,
 * with `--space-4: 16px`) is neither: nothing on the page moves.
 */
function compare(kind: DesignKind, before: Fact[], after: Fact[]): KindChange {
  const [was, now] = [before, after].map((facts) =>
    facts.filter((f) => f.kind === kind),
  ) as [Fact[], Fact[]];
  const [nWas, nNow] = [count(was), count(now)];
  const [inWas, inNow] = [resolver(before), resolver(after)];
  const gained = more(nNow, nWas);
  const lost = more(nWas, nNow);
  const gainedAs = new Set(gained.map(inNow));
  const lostAs = new Set(lost.map(inWas));
  const oldValues = new Set(was.flatMap((f) => (f.value ?? "").split(" ")));
  const oldNames = new Set(was.map((f) => f.defines));
  const renames = new Set(
    now
      .filter(
        (f) =>
          f.defines && !oldNames.has(f.defines) && oldValues.has(f.value ?? ""),
      )
      .map((f) => f.key),
  );
  const added = gained.filter((k) => !lostAs.has(inNow(k)) && !renames.has(k));
  const removed = lost.filter((k) => !gainedAs.has(inWas(k)));
  const [low, high] = NEEDED[kind];
  const needed = Math.min(high, Math.max(low, Math.ceil(nWas.size / 10)));
  // Something added beside the old design changes nothing of it: old values have to go.
  const changed =
    added.length > 0 &&
    (removed.length > 0 || nWas.size === 0) &&
    Math.max(added.length, removed.length) >= needed;
  // Putting an element between two others already ends one pair, so markup needs them all.
  const gone = kind === "markup" ? needed : Math.ceil(needed / 2);
  return {
    added,
    removed,
    had: nWas.size,
    changed,
    replaced: changed && removed.length >= Math.min(nWas.size, gone),
  };
}

/**
 * Whether a set of changed files is a new design or the old one in new colours. A
 * redesign replaces the layout or the page's structure, so some of the old one is gone and
 * not only something added beside it, and changes at least two more kinds. Pure.
 */
export function judgeRedesign(files: DesignFile[]): DesignChange {
  const before = files.flatMap((f) => readDesign(f.path, f.before));
  const after = files.flatMap((f) => readDesign(f.path, f.after));
  const kinds = Object.fromEntries(
    KINDS.map((k) => [k, compare(k, before, after)]),
  ) as Record<DesignKind, KindChange>;
  const colour = (facts: Fact[]) =>
    count(facts.filter((f) => f.kind === "colour"));
  return {
    redesigned:
      (kinds.layout.replaced || kinds.markup.replaced) &&
      KINDS.filter((k) => kinds[k].changed).length >= 3,
    colours: more(colour(after), colour(before)).length,
    kinds,
  };
}

const list = (names: string[]): string =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

/** Nothing but colours changed, or nothing at all. */
const isPaintOnly = (c: DesignChange): boolean =>
  KINDS.every((k) => c.kinds[k].added.length + c.kinds[k].removed.length === 0);

/** Why a change is no redesign, for the builder's fix round and the person after it. */
export function recolorReason(c: DesignChange): string {
  const done = (k: DesignKind) =>
    k === "layout" || k === "markup" ? c.kinds[k].replaced : c.kinds[k].changed;
  const same = KINDS.filter((k) => !done(k));
  const moved = KINDS.filter(done);
  const none = isPaintOnly(c);
  const head = none
    ? c.colours > 0
      ? "Only colours changed."
      : "Nothing about the look changed."
    : "This is the old design with small changes, not a redesign.";
  const found = [
    `${c.colours} new colour value${c.colours === 1 ? "" : "s"}`,
    ...KINDS.map((k) => {
      const { added, removed } = c.kinds[k];
      const some = added.slice(0, 3).map((a) => `\`${a}\``);
      return `${NAMES[k]}: ${
        added.length + removed.length === 0
          ? "nothing"
          : `${added.length} new, ${removed.length} gone${some.length ? ` (${some.join(", ")})` : ""}`
      }`;
    }),
  ];
  return [
    `${head} The ${list(same.map((k) => NAMES[k]))} ${same.length === 1 ? "is" : "are"} still the old one${same.length === 1 ? "" : "s"}.`,
    "The card asks for a new composition: rebuild it from DESIGN.md and the direction it names, starting with the layout and the page's structure, then type, spacing and shape, and colour last. Content and behaviour stay.",
    "To pass, the layout or the page structure is replaced and at least two more of layout, page structure, type, spacing and shape clearly change.",
    `Found in the diff: ${found.join("; ")}.`,
    ...(moved.length > 0
      ? [`Changed enough already: ${list(moved.map((k) => NAMES[k]))}.`]
      : []),
  ].join("\n");
}

export type RedesignVerdict =
  | { judged: false; why: string }
  | { judged: true; ok: true; why: "" }
  | { judged: true; ok: false; why: string; paintOnly: boolean };

/** Judges a full-context patch. A patch in a language it can't read is left to the reviewer. */
export function redesignVerdict(patch: string): RedesignVerdict {
  const files = filesOfPatch(patch).filter((f) => fileKind(f.path));
  if (files.some((f) => fileKind(f.path) === "unread"))
    return {
      judged: false,
      why: "the change has interface files in a language this check can't read",
    };
  const change = judgeRedesign(files);
  if (change.redesigned) return { judged: true, ok: true, why: "" };
  return {
    judged: true,
    ok: false,
    why: recolorReason(change),
    paintOnly: isPaintOnly(change),
  };
}
