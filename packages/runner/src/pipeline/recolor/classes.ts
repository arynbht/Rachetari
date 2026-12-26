import { COLOUR, normalValue } from "./css.js";
import { closing, type Fact, type Kind } from "./scan.js";

/** A Tailwind value: a number, a fraction, a named size, `[…]` or `(--token)`. */
const V =
  "(?:\\d+(?:\\.\\d+)?(?:/\\d+)?|px|full|auto|none|screen|fit|min|max|dvh|svh|lvh|dvw|\\d*x[sl]|sm|md|lg|prose|\\[[^\\]]+\\]|\\([^)]+\\))";
const word = (...alternatives: string[]) =>
  new RegExp(`^-?(?:${alternatives.join("|")})$`);

/** Tailwind's utilities by the part of the design they set. Colours are what is left. */
const UTILITIES: ReadonlyArray<readonly [Kind, RegExp]> = [
  [
    "layout",
    word(
      `(?:w|h|size|min-w|min-h|max-w|max-h|basis|columns|inset|inset-[xy]|top|right|bottom|left|start|end)-${V}`,
      "(?:grid|inline)-(?:cols|rows|flow|grid|flex|block)(?:-[\\w[\\](),./%-]+)?",
      "(?:auto-(?:cols|rows)|col|row)-[\\w[\\](),./%-]+",
      "order-(?:\\d+|first|last|none)",
      "flex-(?:row|col|wrap|nowrap|row-reverse|col-reverse|wrap-reverse|auto|initial|none|\\d+|\\[[^\\]]+\\])",
      "(?:grow|shrink)(?:-0)?",
      "(?:justify|items|content|self|place)-(?:items-|content-|self-)?(?:start|end|center|between|around|evenly|stretch|baseline|normal|auto)",
      "aspect-(?:square|video|auto|\\[[^\\]]+\\])",
      "overflow-(?:[xy]-)?(?:hidden|auto|scroll|visible|clip)",
      "object-(?:cover|contain|fill|none|center|top|bottom|left|right)",
      "float-(?:left|right|none)",
      "max-w-screen-(?:sm|md|lg|xl|2xl)",
    ),
  ],
  [
    "type",
    word(
      "text-(?:xs|sm|base|lg|\\d*xl|left|center|right|justify|start|end|balance|pretty|wrap|nowrap)(?:/[\\w.[\\]]+)?",
      "text-\\[-?(?:[\\d.]+(?:px|rem|em|vw|%)|length:[^\\]]+|clamp[^\\]]+|calc[^\\]]+)\\](?:/[\\w.[\\]]+)?",
      "font-(?:thin|extralight|light|normal|medium|semibold|bold|extrabold|black|sans|serif|mono|display|heading|body|\\d+|\\[[^\\]]+\\]|\\([^)]+\\))",
      "leading-(?:none|tight|snug|normal|relaxed|loose|\\d+|\\[[^\\]]+\\])",
      "tracking-(?:tighter|tight|normal|wide|wider|widest|\\[[^\\]]+\\])",
      "(?:not-)?italic|uppercase|lowercase|capitalize|normal-case|underline|no-underline",
      "(?:tabular|oldstyle|lining|proportional)-nums|line-clamp-\\d+|indent-\\d+",
    ),
  ],
  [
    "spacing",
    word(
      `(?:p|m|gap|space|scroll-m|scroll-p)(?:[xytrblse]|-[xy])?-${V}(?:-reverse)?`,
    ),
  ],
  [
    "shape",
    word(
      "rounded(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee))?(?:-(?:none|xs|sm|md|lg|\\d*xl|full|\\[[^\\]]+\\]|\\([^)]+\\)))?",
      "(?:border|divide)(?:-[xytrblse])?(?:-(?:\\d+|\\[[\\d.]+(?:px|rem)\\]))?",
      "(?:border|divide|outline)-(?:solid|dashed|dotted|double|none)",
      "(?:ring|outline|ring-offset)(?:-(?:\\d+|\\[[\\d.]+(?:px|rem)\\]))?",
      "(?:shadow|drop-shadow|inset-shadow)(?:-(?:none|2?xs|sm|md|lg|2?xl|inner))?",
      "shadow-\\[[^\\]]*\\d[^\\]]*\\]",
    ),
  ],
];
/** Utilities that are ordinary words, so they count only inside a class list. */
const WORDS =
  /^(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|table|contents|hidden|static|fixed|absolute|relative|sticky|container)$/;
const COLOURED =
  /^(?:bg|text|border(?:-[xytrblse])?|ring|ring-offset|fill|stroke|from|via|to|divide|outline|accent|caret|decoration|placeholder|shadow)-(?:\[[^\]]+\]|\([^)]+\)|[a-z]+(?:-[a-z]+)*(?:-\d{2,3})?(?:\/\S+)?)$/;

/** The utility after its variants: `md:hover:p-4` is `md:hover:` and `p-4`. */
function split(token: string): [string, string] {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === "[" || c === "(") depth += 1;
    else if (c === "]" || c === ")") depth -= 1;
    else if (c === ":" && depth === 0) cut = i + 1;
  }
  return [token.slice(0, cut), token.slice(cut).replace(/^!|!$/g, "")];
}

/** The fact one class states, or undefined when it is no Tailwind utility. */
export function classFact(token: string, inList: boolean): Fact | undefined {
  const [variants, utility] = split(token);
  if (inList && WORDS.test(utility))
    return { kind: "layout", key: `.${variants}${utility}` };
  if (!inList && !utility.includes("-")) return undefined;
  const same = utility.includes("[")
    ? utility.replace(/\[[^\]]+\]/, (v) =>
        normalValue(
          utility.includes("shadow") ? "box-shadow" : "",
          v.slice(1, -1).replaceAll("_", " "),
        ),
      )
    : utility;
  const kind = UTILITIES.find(([, re]) => re.test(utility))?.[0];
  if (kind && same !== `shadow-${COLOUR}`)
    return { kind, key: `.${variants}${same}` };
  return COLOURED.test(utility)
    ? { kind: "colour", key: `.${token}` }
    : undefined;
}

/** What separates classes in a list, in markup or in code around it. */
const BREAK = /[\s"'`,;{}]+/;

export const classFacts = (list: string, inList: boolean): Fact[] =>
  list
    .split(BREAK)
    .map((t) => classFact(t, inList))
    .filter((f) => f !== undefined);

const REGION =
  /(?<![\w-])(?:class|className|:class|ngClass)\s*=\s*(["'{])|(?<![\w.-])(?:cn|cx|clsx|cva|tv|twMerge|twJoin|classNames|classnames)(\()/g;

/**
 * The Tailwind utilities a markup or theme file uses. In a class attribute or a class
 * helper's arguments every utility counts; elsewhere (a list kept in a constant) only
 * those that can't be an ordinary word.
 */
export function readClasses(src: string): Fact[] {
  const facts: Fact[] = [];
  let rest = "";
  let from = 0;
  REGION.lastIndex = 0;
  for (let m = REGION.exec(src); m; m = REGION.exec(src)) {
    const open = REGION.lastIndex - 1;
    const quote = m[1] === "{" ? undefined : m[1];
    const close = quote ? src.indexOf(quote, open + 1) : closing(src, open);
    const end = close < 0 ? src.length : close;
    facts.push(...classFacts(src.slice(open + 1, end), true));
    rest += `${src.slice(from, m.index)} `;
    from = end;
    REGION.lastIndex = Math.max(end, open + 1);
  }
  return [...facts, ...classFacts(rest + src.slice(from), false)];
}
