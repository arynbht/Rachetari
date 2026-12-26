#!/usr/bin/env node
// Adds the search-engine and AI-search lines (templates/website.md) to CHECKLIST.md when
// the repo serves a website (refit work package 4.23), and nothing in any other repo.
//
// Usage: node website.mjs [--dry-run | --public | --private] [<repo dir>]
//   (no flag)   add the lines when a website is found
//   --dry-run   say what was found; write nothing
//   --public    add the lines whatever was found: a site this script can't see
//   --private   no public pages (an internal tool, all behind sign-in): take the lines out
//               and leave one n/a line, so a re-run doesn't add them back
// Exit: 0 done, or nothing to add; 1 CHECKLIST.md is missing, or a section the lines go in;
// 2 bad arguments.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { withEol } from "./eol.mjs";

const FRAMEWORKS = [
  "next",
  "nuxt",
  "astro",
  "gatsby",
  "@sveltejs/kit",
  "@remix-run/react",
  "@react-router/dev",
  "@tanstack/react-start",
  "@solidjs/start",
  "@docusaurus/core",
  "@11ty/eleventy",
  "vitepress",
  "react-scripts",
];
/** With these an index.html is an app's window, not a page on the web. */
const APP_SHELLS = ["electron", "@tauri-apps/api", "@capacitor/core"];
const SITE_FILES = ["hugo.toml", "hugo.yaml", "_config.yml", "mkdocs.yml", "index.html", "public/index.html"];

const folders = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules")
        .map((e) => e.name)
        .sort()
    : [];

function readPackage(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) ?? {};
  } catch {
    return {};
  }
}

/** What makes one folder a website, or undefined. A published library's own demo page doesn't count. */
function siteIn(dir) {
  const pkg = readPackage(dir);
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  if (APP_SHELLS.some((name) => deps[name])) return undefined;
  if (!pkg.private && (pkg.exports || pkg.module || pkg.bin)) return undefined;
  return FRAMEWORKS.find((name) => deps[name]) ?? SITE_FILES.find((file) => existsSync(join(dir, file)));
}

/**
 * The first website in the repo, as `{ at, by }` (the folder and the framework or file
 * that says so), or undefined. Looks at the root, its folders and those in `apps/` and
 * `packages/`. It can't tell a public site from an internal tool: /setup asks.
 */
export function findWebsite(repo) {
  const top = folders(repo);
  const nested = ["apps", "packages"].flatMap((d) => folders(join(repo, d)).map((n) => `${d}/${n}`));
  for (const at of [".", ...top, ...nested]) {
    const by = siteIn(join(repo, at));
    if (by) return { at, by };
  }
  return undefined;
}

const HEADING = /^## (.+)$/;
const WEB_ID = /`(web\.[a-z-]+)`/;
const NO_PUBLIC_PAGES = "- n/a: `web.public` this repo has no public pages for search engines to find";

/** The template's lines by section: `{ ux: ["- [ ] ...", ...], ... }`. */
export function websiteLines() {
  const file = fileURLToPath(new URL("./templates/website.md", import.meta.url));
  const out = {};
  let section;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    section = HEADING.exec(line)?.[1] ?? section;
    if (line.startsWith("- [ ] ")) (out[section] ??= []).push(line);
  }
  return out;
}

/** The checklist with `lines` at the end of `section`; undefined when it has no such section. */
function addTo(text, section, lines) {
  const all = text.trimEnd().split("\n");
  const start = all.indexOf(`## ${section}`);
  if (start === -1) return undefined;
  const next = all.findIndex((l, i) => i > start && HEADING.test(l));
  const end = next === -1 ? all.length : next;
  // A section with something to check no longer is n/a, and the shell hides the lines of one that is.
  const isSectionNa = (l) => lines[0].startsWith("- [ ]") && /^- n\/a: (?!`)/.test(l);
  const kept = all.slice(start + 1, end).filter((l) => !isSectionNa(l)).join("\n").trim();
  const block = [all[start], "", ...(kept ? [kept] : []), ...lines, ""];
  return `${[...all.slice(0, start), ...block, ...all.slice(end)].join("\n").trimEnd()}\n`;
}

/** The checklist with every website line it doesn't have yet. An id that's there, `n/a` included, is kept. */
export function addWebsiteLines(text) {
  let out = text;
  let added = 0;
  for (const [section, lines] of Object.entries(websiteLines())) {
    const fresh = lines.filter((l) => !text.includes(`\`${WEB_ID.exec(l)[1]}\``));
    if (fresh.length === 0) continue;
    out = addTo(out, section, fresh);
    if (out === undefined) return { missing: section };
    added += fresh.length;
  }
  return { text: out, added };
}

const without = (text, drop) =>
  text
    .split("\n")
    .filter((l) => !drop(l))
    .join("\n");
const isWebLine = (l) => l.startsWith("- ") && WEB_ID.test(l);

function main(argv) {
  let args;
  try {
    const flag = { type: "boolean", default: false };
    args = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { "dry-run": flag, public: flag, private: flag },
    });
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  const { values, positionals } = args;
  if (Object.values(values).filter(Boolean).length > 1 || positionals.length > 1) {
    console.error("usage: node website.mjs [--dry-run | --public | --private] [<repo dir>]");
    return 2;
  }
  const repo = resolve(positionals[0] ?? ".");
  const found = findWebsite(repo);
  console.log(found ? `website: ${found.by} in ${found.at}` : "website: none found");
  if (values["dry-run"] || (!found && !values.public && !values.private)) return 0;

  const file = join(repo, "CHECKLIST.md");
  if (!existsSync(file)) {
    console.log("no CHECKLIST.md: nothing written");
    return 1;
  }
  const raw = readFileSync(file, "utf8");
  const before = withEol(raw, "lf");
  const save = (text) => writeFileSync(file, withEol(text, raw.includes("\r\n") ? "crlf" : "lf"));
  const noSection = (name) => {
    console.log(`CHECKLIST.md has no "## ${name}" section: nothing written`);
    return 1;
  };
  if (values.private) {
    const text = addTo(without(before, isWebLine), "product", [NO_PUBLIC_PAGES]);
    if (text === undefined) return noSection("product");
    save(text);
    console.log("no public pages: one n/a line under product, and no website lines");
    return 0;
  }
  if (!values.public && before.includes("`web.public`")) {
    console.log("CHECKLIST.md says there are no public pages: nothing added");
    return 0;
  }
  const r = addWebsiteLines(without(before, (l) => l.includes("`web.public`")));
  if (r.missing) return noSection(r.missing);
  if (r.added > 0) save(r.text);
  console.log(`${r.added} website line(s) added. No public pages after all? Run it with --private.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
