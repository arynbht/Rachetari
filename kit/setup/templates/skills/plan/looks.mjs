// Tells a new design from a recolor. No dependencies.
//
// Usage: node looks.mjs <page.html>... [--old <file>...]
//
// Compares the pages with each other, and with the page they replace (--old, its HTML and
// stylesheets), with every colour taken out. Two that are still mostly the same differ in
// paint only. Exit: 0 all different; 1 some are alike; 2 bad arguments.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Above this share in common, two pages are one design. */
export const ALIKE = 0.5;

const COLOUR_ONLY =
  /^(color|background-color|border(-\w+)?-color|outline-color|fill|stroke|accent-color|caret-color|text-decoration-color|color-scheme|opacity)$/;
const A_COLOUR = /#[0-9a-f]{3,8}\b|\b(rgb|hsl|hwb|lab|lch|oklab|oklch|color|color-mix)a?\((?:[^()]|\([^()]*\))*\)/gi;

/** The page's own <style> blocks, and the local stylesheets it links to. */
function cssOf(file) {
  const text = readFileSync(file, "utf8");
  if (file.endsWith(".css")) return text;
  const linked = [...text.matchAll(/<link\b[^>]*href=["']([^"':?#]+\.css)["']/gi)]
    .flatMap(([, href]) => [join(dirname(file), href)])
    .filter((f) => existsSync(f));
  return [
    ...[...text.matchAll(/<style[^>]*>([^]*?)<\/style>/gi)].map((m) => m[1]),
    ...linked.map((f) => readFileSync(f, "utf8")),
  ].join("\n");
}

/** `padding: 1rem 2rem` for every rule that isn't about colour, with variables filled in. */
export function shapeOf(css) {
  const plain = css.replace(/\/\*[^]*?\*\//g, "");
  const vars = new Map(
    [...plain.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)].map((m) => [m[1], m[2].trim()]),
  );
  const fill = (value) =>
    value.replace(/var\((--[\w-]+)(?:,[^()]*)?\)/g, (all, name) => vars.get(name) ?? all);
  const out = new Set();
  for (const [, prop, value] of plain.matchAll(/(?:^|[{;\s])([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/g)) {
    if (prop.startsWith("--") || COLOUR_ONLY.test(prop)) continue;
    const bare = fill(fill(value)).replace(A_COLOUR, "").replace(/\s+/g, " ").trim();
    if (bare) out.add(`${prop}: ${bare}`);
  }
  return out;
}

/** What sits directly inside what: `main>section`, `li>a`. */
export function bonesOf(html) {
  const body = /<body[^>]*>([^]*)<\/body>/i.exec(html)?.[1] ?? html;
  const open = ["body"];
  const out = new Set();
  for (const [, close, tag, self] of body
    .replace(/<(script|style|svg)\b[^]*?<\/\1>/gi, "<$1/>")
    .matchAll(/<(\/?)([a-z][a-z0-9-]*)\b[^>]*?(\/?)>/gi)) {
    if (close) {
      const at = open.lastIndexOf(tag);
      if (at > 0) open.length = at;
      continue;
    }
    out.add(`${open.at(-1)}>${tag}`);
    if (!self && !/^(img|br|hr|input|meta|link|source)$/i.test(tag)) open.push(tag);
  }
  return out;
}

const inCommon = (a, b) => {
  const both = [...a].filter((x) => b.has(x)).length;
  return both === 0 ? 0 : both / (a.size + b.size - both);
};

/** How much of two pages is the same once the colours are gone, from 0 to 1. */
export function likeness(a, b) {
  const shape = inCommon(a.shape, b.shape);
  if (a.bones.size === 0 || b.bones.size === 0) return shape;
  return 0.7 * shape + 0.3 * inCommon(a.bones, b.bones);
}

export function readPage(files) {
  const html = files.filter((f) => !f.endsWith(".css")).map((f) => readFileSync(f, "utf8"));
  return { shape: shapeOf(files.map(cssOf).join("\n")), bones: bonesOf(html.join("\n")) };
}

export function compare(pages) {
  const rows = [];
  pages.forEach((a, i) => {
    for (const b of pages.slice(i + 1)) {
      const share = likeness(a, b);
      rows.push({ a: a.name, b: b.name, share, alike: share > ALIKE });
    }
  });
  return rows;
}

function main(argv) {
  const at = argv.indexOf("--old");
  const news = at === -1 ? argv : argv.slice(0, at);
  const old = at === -1 ? [] : argv.slice(at + 1);
  if (news.length + (old.length > 0 ? 1 : 0) < 2 || [...news, ...old].some((f) => !existsSync(f))) {
    console.error("usage: node looks.mjs <page.html>... [--old <file>...]");
    return 2;
  }
  const pages = news.map((f) => ({ name: basename(f), ...readPage([f]) }));
  if (old.length > 0) pages.push({ name: "the page today", ...readPage(old) });
  const rows = compare(pages);
  for (const r of rows)
    console.log(
      `${r.a} and ${r.b}: ${Math.round(r.share * 100)}% the same without colour${r.alike ? ". This is one design in two paints: change the layout, type, spacing and shape of one" : ""}`,
    );
  return rows.some((r) => r.alike) ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
