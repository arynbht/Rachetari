import { closing, endOfString, type Fact } from "./scan.js";

const VOID =
  /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;
/** The inside of an icon says nothing about the page. */
const DRAWING =
  /^(?:path|g|circle|ellipse|rect|line|polyline|polygon|defs|stop|use|mask|clipPath|linearGradient|radialGradient)$/;
const TAG = /<(\/?)([A-Za-z][\w.:-]*)(?=[\s/>])/g;
/** Tags that may follow a word directly; `useState<Row>` and `a<b` are no tags. */
const INLINE =
  /^(?:a|abbr|b|br|code|em|i|img|input|kbd|mark|small|span|strong|sub|sup|time|u|wbr)$/;

/** Where a tag that opens before `at` ends: the index of its `>`. */
function tagEnd(src: string, at: number): number {
  for (let i = at; i < src.length; i++) {
    const c = src[i];
    if (c === ">") return i;
    if (c === "{") i = closing(src, i) - 1;
    else if (c === '"') {
      const end = src.indexOf('"', i + 1);
      if (end < 0) return at;
      i = end;
    } else if (c === "'" || c === "`") i = endOfString(src, i);
  }
  return at;
}

/**
 * A file's elements as pairs of neighbours: `^+h1` is an h1 that comes first in its
 * parent, `h1+p` a p after an h1, `p+$` a p that comes last. Adding, removing, wrapping
 * or moving one element changes two or three pairs; new classes or text change none.
 */
export function readMarkup(src: string): Fact[] {
  const facts: Fact[] = [];
  const open: { name: string; last: string }[] = [{ name: "", last: "^" }];
  const pair = (a: string, b: string) =>
    facts.push({ kind: "markup", key: `<${a}+${b}>` });
  TAG.lastIndex = 0;
  for (let m = TAG.exec(src); m; m = TAG.exec(src)) {
    const [, slash, name = ""] = m;
    if (DRAWING.test(name)) continue;
    const glued = /[\w)\]]/.test(src[m.index - 1] ?? "");
    if (glued && !slash && !INLINE.test(name)) continue;
    if (slash) {
      const at = open.findLastIndex((t) => t.name === name);
      if (at < 1) continue;
      pair(open[at]?.last ?? "^", "$");
      open.length = at;
      continue;
    }
    const end = tagEnd(src, TAG.lastIndex);
    const parent = open.at(-1);
    if (parent) {
      pair(parent.last, name);
      parent.last = name;
    }
    if (src[end - 1] !== "/" && !VOID.test(name))
      open.push({ name, last: "^" });
    TAG.lastIndex = Math.max(end, TAG.lastIndex);
  }
  return facts;
}
