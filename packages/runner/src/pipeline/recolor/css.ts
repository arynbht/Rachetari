import { closing, endOfString, type Fact, type Kind } from "./scan.js";

const EDGE = "(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?";
/** Which part of a design each CSS property belongs to; one in no row is paint or motion. */
const PROPS: ReadonlyArray<readonly [Kind, RegExp]> = [
  [
    "layout",
    /^(?:display|position|top|right|bottom|left|inset.*|float|clear|grid.*|flex.*|order|columns?(?:-count|-width|-span)?|(?:min-|max-)?(?:width|height|inline-size|block-size)|aspect-ratio|(?:justify|align|place)-.*|overflow.*|object-(?:fit|position)|container.*)$/,
  ],
  [
    "type",
    /^(?:font.*|line-height|letter-spacing|word-spacing|text-(?:transform|align|indent|wrap|decoration(?:-line|-thickness|-style)?|underline-offset)|hyphens)$/,
  ],
  [
    "spacing",
    /^(?:margin.*|padding.*|(?:row-|column-)?gap|border-spacing|scroll-(?:margin|padding).*)$/,
  ],
  [
    "shape",
    new RegExp(
      `^(?:border${EDGE}(?:-width|-style)?|border-(?:.*-)?radius|outline(?:-width|-style|-offset)?|box-shadow|text-shadow|filter|clip-path|mask.*)$`,
    ),
  ],
];

/** Which part of a design a token's name says it is for, once its value is no colour. */
const TOKEN_NAMES: ReadonlyArray<readonly [Kind, RegExp]> = [
  ["shape", /radi(?:us|i)|round|corner|shadow|elevation|border|stroke|outline/],
  [
    "type",
    /font|type|leading|line-?height|tracking|letter|text|heading|weight/,
  ],
  ["spacing", /spac|gap|pad|margin|gutter|inset/],
  [
    "layout",
    /width|height|container|column|grid|breakpoint|screen|sidebar|(?:max|min)-?[wh]/,
  ],
];
const PAINT = /colou?r|background|^bg|fill|stroke|^accent/;

const kindIn = (
  rows: ReadonlyArray<readonly [Kind, RegExp]>,
  name: string,
): Kind | undefined => rows.find(([, re]) => re.test(name))?.[0];

/** `borderRadius` to `border-radius`. */
const kebab = (name: string) =>
  name.replace(/[A-Z]/g, (c) => `-${c}`).toLowerCase();

const COLOUR_CALL =
  /(?<![\w-])(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab|color|color-mix|light-dark)\(|(?<![\w-])theme\(\s*['"]?colors?\./g;
/** What a colour becomes, so two colours are the same fact. */
export const COLOUR = "<c>";

function withoutColours(value: string): string {
  let out = "";
  let from = 0;
  COLOUR_CALL.lastIndex = 0;
  for (let m = COLOUR_CALL.exec(value); m; m = COLOUR_CALL.exec(value)) {
    out += value.slice(from, m.index) + COLOUR;
    from = closing(value, value.indexOf("(", m.index));
    COLOUR_CALL.lastIndex = from;
  }
  return (out + value.slice(from)).replace(
    /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/g,
    COLOUR,
  );
}

/** A bare channel triplet, `222 47% 11%`, as shadcn keeps its colours. */
const CHANNELS =
  /^-?[\d.]+(?:deg)?[\s,]+[\d.]+%[\s,]+[\d.]+%(?:\s*\/\s*[\d.]+%?)?$/;
/** Properties whose value mixes geometry and a colour. */
const MIXED =
  /^(?:border|outline|box-shadow|text-shadow|text-decoration|filter)/;
/** Words in those values that are no colour. */
const NOT_COLOUR =
  /^(?:none|solid|dashed|dotted|double|groove|ridge|inset|outset|hidden|thin|medium|thick|auto|0|inherit|initial|unset|revert|underline|overline|line-through|wavy|from-font|var|calc|min|max|clamp|drop-shadow|blur|px|rem|em|c)$/;
const GEOMETRY_NAME = /shadow|width|radius|size|space|elevation|ring$/;

/** One spelling per value: lower case, plain numbers, `rem` as `px`, every colour as `<c>`. */
export function normalValue(prop: string, raw: string): string {
  let v = withoutColours(
    raw
      .toLowerCase()
      .replace(/!important|!default/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
  if (MIXED.test(prop))
    v = v
      .replace(/var\(\s*--([\w-]+)[^()]*\)|\$([\w-]+)/g, (all, a, b) =>
        GEOMETRY_NAME.test(String(a ?? b)) ? String(all) : COLOUR,
      )
      .replace(/(?<![\w$<-])[a-z]+(?![\w(>-])/g, (word) =>
        NOT_COLOUR.test(word) ? word : COLOUR,
      );
  return v
    .replace(
      /(?<![\w#.-])(-?)(\d*\.?\d+)(rem|px)?(?![\w.])/g,
      (_, sign: string, n: string, unit?: string) => {
        const size = Number(n) * (unit === "rem" ? 16 : 1);
        return size === 0
          ? "0"
          : `${sign}${Number(size.toFixed(3))}${unit ? "px" : ""}`;
      },
    )
    .replace(/\s*,\s*/g, ",");
}

/** Whether a token's value is a colour, or only another token's name, which moves nothing. */
const paintValue = (value: string): boolean =>
  value.includes(COLOUR) ||
  CHANNELS.test(value) ||
  !/\d/.test(value.replace(/var\([^()]*\)|[$@][\w-]+/g, ""));

/** The fact one custom property, SCSS variable or theme entry states, or undefined. */
export function tokenFact(name: string, raw: string): Fact | undefined {
  const plain = kebab(name).replace(/^[-$@]+/, "");
  const value = normalValue("", raw);
  const kind = kindIn(TOKEN_NAMES, plain);
  const shadow = kind === "shape" && /shadow|elevation/.test(plain);
  const fontName = kind === "type" && /font|family/.test(plain);
  const base = { defines: name, value };
  if (fontName && !value.includes(COLOUR) && !/colou?r/.test(plain))
    return { ...base, kind, key: `${name}:${value}` };
  if (shadow && /\d/.test(value) && !CHANNELS.test(value) && value !== COLOUR)
    return { ...base, kind, key: `${name}:${value}` };
  if (paintValue(value))
    return { kind: "colour", key: `${name}:${raw.trim()}` };
  return kind && { ...base, kind, key: `${name}:${value}` };
}

/** The fact one declaration states, or undefined when it is neither look nor colour. */
export function declarationFact(name: string, raw: string): Fact | undefined {
  if (/^(?:--|\$|@)/.test(name)) return tokenFact(name, raw);
  const prop = kebab(name).replace(/^-(?:webkit|moz|ms)-/, "");
  const kind = kindIn(PROPS, prop);
  const value = normalValue(prop, raw);
  if (kind && value !== COLOUR) return { kind, key: `${prop}:${value}`, value };
  return kind || PAINT.test(prop) || value.includes(COLOUR)
    ? { kind: "colour", key: `${prop}:${raw.trim().toLowerCase()}` }
    : undefined;
}

const DECLARATION = /^\s*((?:--|\$|@)?[\w-]+)\s*:\s*([\s\S]+)$/;

/** A stylesheet's declarations, and the class lists its `@apply` lines name. */
export function readCss(css: string): { facts: Fact[]; applied: string[] } {
  const facts: Fact[] = [];
  const applied: string[] = [];
  const end = (text: string) => {
    const apply = /^\s*@apply\s+([\s\S]+)$/.exec(text)?.[1];
    if (apply) return void applied.push(apply);
    const d = DECLARATION.exec(text);
    const fact = d && declarationFact(d[1] ?? "", d[2] ?? "");
    if (fact) facts.push(fact);
  };
  let from = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") i = endOfString(css, i);
    else if (c === "(" || (c === "#" && css[i + 1] === "{"))
      i = closing(css, c === "(" ? i : i + 1) - 1;
    else if (c === "{") from = i + 1;
    else if (c === ";" || c === "}") {
      end(css.slice(from, i));
      from = i + 1;
    }
  }
  end(css.slice(from));
  return { facts, applied };
}

const ENTRY =
  /([A-Za-z_$][\w$]*|"[^"\n]*"|'[^'\n]*'|\d+)\s*:\s*(\{|(?:\[\s*)?"[^"\n]*"|(?:\[\s*)?'[^'\n]*'|`[^`]*`|-?[\d.]+(?![\w.]))|[{}]/g;

/**
 * Style objects and theme files: `{ padding: 16 }`, `borderRadius: { lg: "12px" }`. An
 * entry with no kind of its own takes its group's.
 */
export function readObject(js: string): Fact[] {
  const facts: Fact[] = [];
  const groups: string[] = [];
  for (const m of js.matchAll(ENTRY)) {
    const [all, key, value = ""] = m;
    if (all === "{") groups.push("");
    else if (all === "}") groups.pop();
    else if (key !== undefined) {
      const name = key.replace(/^["']|["']$/g, "");
      if (value === "{") {
        groups.push(name);
        continue;
      }
      const raw = value.replace(/^\[?\s*["'`]|["'`]$/g, "");
      const own = kindIn(PROPS, kebab(name));
      const group = groups.filter(Boolean).join(".");
      const fact = own
        ? declarationFact(name, /^-?[\d.]+$/.test(raw) ? `${raw}px` : raw)
        : tokenFact(group ? `${group}.${name}` : name, raw);
      if (fact) facts.push(fact);
    }
  }
  return facts;
}
