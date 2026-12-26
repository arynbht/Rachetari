import { isTestFile } from "../diff.js";
import { classFacts, readClasses } from "./classes.js";
import { readCss, readObject } from "./css.js";
import { readMarkup } from "./markup.js";
import { closing, without, type Fact } from "./scan.js";

const STYLES = ["css", "scss", "sass", "less", "pcss", "postcss"];
const MARKUP =
  "html htm tsx jsx vue svelte astro mdx erb ejs hbs php twig liquid njk cshtml razor".split(
    " ",
  );
/** Theme, token and variant files; other scripts say nothing about the look. */
const SCRIPTS = ["ts", "js", "mjs", "cjs", "mts", "cts"];
const THEME_NAME =
  /theme|token|tailwind|colou?r|palette|style|variant|design|typograph|spacing/i;
/** Interfaces drawn in a language this can't read: such a card is left to the reviewer. */
export const UNREAD = ["swift", "kt", "dart", "xaml", "axaml", "qml", "pug"];

/** The extensions whose diff is asked for. */
export const DESIGN_EXTENSIONS = [...STYLES, ...MARKUP, ...SCRIPTS, ...UNREAD];

const SKIP =
  /(?:^|\/)(?:node_modules|dist|build|out|coverage|vendor|generated|__snapshots__|\.next|evidence|screenshots|ui-shots|shots)\/|^design\/directions\/|\.min\.|\.gen(?:erated)?\.|\.d\.[cm]?ts$/i;
/** A line this long is a machine's; a file this big is not read. */
const LONG_LINE = 5_000;
const BIG_FILE = 1_000_000;

type FileKind = "style" | "markup" | "theme" | "unread";

/** How a file is read, or undefined when it says nothing about the look. Pure. */
export function fileKind(path: string): FileKind | undefined {
  if (SKIP.test(path) || isTestFile(path)) return undefined;
  const name = path.split("/").at(-1) ?? "";
  const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
  if (STYLES.includes(ext)) return "style";
  if (MARKUP.includes(ext)) return "markup";
  if (UNREAD.includes(ext)) return "unread";
  return SCRIPTS.includes(ext) && THEME_NAME.test(path) ? "theme" : undefined;
}

const machineMade = (text: string): boolean =>
  text.length > BIG_FILE ||
  /@generated\b/.test(text.slice(0, 500)) ||
  text.split("\n").some((l) => l.length > LONG_LINE);

const cssFacts = (css: string): Fact[] => {
  const { facts, applied } = readCss(css);
  return [...facts, ...applied.flatMap((list) => classFacts(list, true))];
};

/** Takes `<tag …>…</tag>` blocks out; returns what is left and what was inside them. */
function takeBlocks(src: string, tag: string): [string, string[]] {
  const inside: string[] = [];
  let rest = "";
  let from = 0;
  for (;;) {
    const at = src.indexOf(`<${tag}`, from);
    const body = at < 0 ? -1 : src.indexOf(">", at) + 1;
    const end = body < 1 ? -1 : src.indexOf(`</${tag}>`, body);
    if (end < 0) return [rest + src.slice(from), inside];
    inside.push(src.slice(body, end));
    rest += src.slice(from, at);
    from = end + tag.length + 3;
  }
}

const STYLE_OBJECT = /\bstyle\s*=\s*\{(?=\{)/g;
const STYLE_TEXT = /\sstyle\s*=\s*"([^"{]*)"/g;
const STYLED =
  /\b(?:css|createGlobalStyle|globalStyle|styled[.(][\w.()"']*)\s*(?:<[\w\s,]*>)?`([^`]*)`/g;

/** Styles written inside markup or scripts: style attributes, `style={{…}}`, styled``. */
function inlineFacts(src: string): Fact[] {
  const facts: Fact[] = [];
  for (const m of src.matchAll(STYLE_OBJECT)) {
    const at = m.index + m[0].length;
    facts.push(...readObject(src.slice(at, closing(src, at))));
  }
  for (const m of [...src.matchAll(STYLE_TEXT), ...src.matchAll(STYLED)])
    facts.push(...cssFacts(m[1] ?? ""));
  return facts;
}

/** Everything one version of a file says about the look. Pure. */
export function readDesign(path: string, text: string): Fact[] {
  const kind = fileKind(path);
  if (!kind || kind === "unread" || machineMade(text)) return [];
  const plain = without(text, "/*", "*/");
  if (kind === "style") return cssFacts(plain.replace(/^\s*\/\/.*$/gm, ""));
  if (kind === "theme")
    return [...readObject(plain), ...readClasses(plain), ...inlineFacts(plain)];
  const [noStyle, styles] = takeBlocks(without(plain, "<!--", "-->"), "style");
  const [page] = takeBlocks(noStyle, "script");
  return [
    ...styles.flatMap(cssFacts),
    ...inlineFacts(noStyle),
    ...readClasses(noStyle),
    ...readMarkup(page),
  ];
}
