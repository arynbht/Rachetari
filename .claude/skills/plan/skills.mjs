// Names the skills each card needs, and copies them into the repo. No dependencies.
//
// Usage: node skills.mjs pick <plan.json>            name skills on every card, in the plan
//        node skills.mjs pick <CARD.md>              print what fits one card; writes nothing
//        node skills.mjs add <plan.json | CARD.md>   copy the named skills into ./skills
//
// The library is skills/ in Rachetari, installed as kit-skills/ beside the kit's commands.
// Its map.json says when a skill fits: `files` (globs), `words` (in the title, why and
// criteria) or `when` (`screen`, `redesign`). Its order is what comes first.
//
// In plan.json a card may have "disciplines": ["security"] to ask for one, and
// "skipSkills": ["docs/native-writing"] to turn one down. What is in "skills" stays.
// Exit: 0 ok; 1 a named skill is nowhere to be found; 2 bad arguments or no library.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { globToRegExp, riskTier } from "./plan.mjs";

/** Each one is read in full by the builder, so more of them is not better. */
export const MOST = 3;
const NAME = /^[a-z0-9-]+\/[a-z0-9-]+$/;
const read = (file) => readFileSync(file, "utf8");

/** The installed library, or the repo's own when it holds one; undefined when neither does. */
export function findLibrary(repo, env = process.env) {
  const here = dirname(fileURLToPath(import.meta.url));
  return [
    join(here, "..", "..", "kit-skills"),
    join(env.RACHETARI_KIT_TARGET || env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "kit-skills"),
    join(repo, "skills"),
  ].find((dir) => existsSync(join(dir, "map.json")));
}

/** `security/x` from "`security/x`: why" or "security/x"; undefined for DESIGN.md and "none". */
export const skillName = (bullet) => {
  const name = /`([^`]+)`/.exec(bullet)?.[1] ?? bullet.trim().split(/[\s:]+/)[0];
  return NAME.test(name) ? name : undefined;
};

const phrase = (word) =>
  new RegExp(`(?<![a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:s|es)?(?![a-z0-9])`);

const wordsOf = (card) =>
  [card.title, card.why, ...(card.criteria ?? []).map((c) => c.text)].join("\n").toLowerCase();

/** What the repo's own risk paths say a card is about. */
const RISKS = {
  auth: "security",
  payments: "security",
  billing: "security",
  personalData: "legal",
  migrations: "data",
  ciAgentConfig: "cicd",
};

/** Why a skill fits a card, or undefined. */
function reason(skill, card) {
  if (skill.when === "redesign") return card.redesign ? "a redesign" : undefined;
  if (skill.when === "screen" && card.ui) return "a screen";
  const globs = (skill.files ?? []).map(globToRegExp);
  const file = (card.files ?? []).find((f) => globs.some((g) => g.test(f)));
  if (file) return file;
  const text = wordsOf(card);
  const word = (skill.words ?? []).find((w) => phrase(w).test(text));
  return word && `"${word}"`;
}

/**
 * The skills for one card, besides those it names. First one for each discipline asked for,
 * by the card or by the risk paths it touches; then one per discipline before a second of
 * any, in the map's order. A redesign gets its own set, whatever else fits.
 */
export function pickFor(card, map, riskPaths = {}) {
  const risks = riskTier(card.files ?? [], riskPaths).hits.map((h) => RISKS[h.group]);
  const asked = new Set([...(card.disciplines ?? []), ...risks.filter(Boolean)]);
  const own = card.skills ?? [];
  const named = new Set(own.map(skillName));
  const skip = new Set(card.skipSkills ?? []);
  const fits = map.skills
    .map((s) => ({ ...s, because: reason(s, card) }))
    .filter((s) => s.because && !named.has(s.name) && !skip.has(s.name));
  const set = fits.filter((s) => s.when === "redesign");
  const covered = new Set(map.skills.filter((s) => named.has(s.name)).map((s) => s.discipline));
  for (const discipline of asked) {
    if (fits.some((s) => s.discipline === discipline)) continue;
    const first = map.skills.find((s) => s.discipline === discipline && !s.when && !skip.has(s.name));
    if (first && !named.has(first.name)) fits.push({ ...first, because: "asked for" });
  }
  const order = [...fits.filter((s) => asked.has(s.discipline)), ...fits];
  const firsts = [];
  const rest = [];
  for (const s of set.length > 0 ? [] : new Set(order)) {
    (covered.has(s.discipline) ? rest : firsts).push(s);
    covered.add(s.discipline);
  }
  const room = Math.max(0, MOST - [...named].filter(Boolean).length);
  return [...set, ...[...firsts, ...rest].slice(0, room)];
}

const bulletOf = (s) => `\`${s.name}\`: ${s.why}`;

/** Names skills on every card of a plan. Returns what was added, card by card. */
export function pickAll(plan, map) {
  return plan.cards.map((card) => {
    const added = pickFor(card, map, plan.riskPaths);
    card.skills = [...(card.skills ?? []), ...added.map(bulletOf)];
    return { id: card.id, added, skills: card.skills.map(skillName).filter(Boolean) };
  });
}

const section = (text, name) =>
  new RegExp(`^## ${name}\\s*\\n([^]*?)(?=^## |(?![^]))`, "m").exec(text)?.[1] ?? "";
const bulletsIn = (text) => [...text.matchAll(/^- (.+)$/gm)].map((m) => m[1]);

/** What `pick` and `add` need from a card file. */
export function cardFrom(text) {
  const skills = bulletsIn(section(text, "Skills"));
  return {
    title: /^# (.+)$/m.exec(text)?.[1] ?? "",
    why: section(text, "Why"),
    criteria: bulletsIn(section(text, "Acceptance criteria")).map((c) => ({
      text: c.split("· check:")[0],
    })),
    files: bulletsIn(section(text, "Files in scope")).map((f) => /`([^`]+)`/.exec(f)?.[1] ?? f),
    skills: skills.filter((s) => skillName(s)),
    ui: skills.some((s) => s.includes("DESIGN.md")),
    redesign: bulletsIn(section(text, "Constraints")).some((c) => c.startsWith("Redesign:")),
  };
}

/** The shared pages a skill links to as ../../references/x.md, and those they link to. */
function sharedPages(library, folder) {
  const found = new Set();
  const visit = (text) => {
    for (const [, page] of text.matchAll(/references\/([a-z0-9-]+\.md)/g)) {
      const file = join(library, "references", page);
      if (found.has(page) || !existsSync(file)) continue;
      found.add(page);
      visit(read(file));
    }
  };
  for (const f of readdirSync(folder)) if (f.endsWith(".md")) visit(read(join(folder, f)));
  return [...found];
}

const INDEX = `# Skills

Copied from the Rachetari library by \`/plan\`, for the cards that name them. A card names at
most three under "Skills" (a redesign, four); the builder and the reviewer get their text.
`;

/** Copies the named skills the repo doesn't have. One that is there is left as it is. */
export function addSkills(names, { repo, library, map }) {
  const copied = [];
  const missing = [];
  for (const name of new Set(names)) {
    const dest = join(repo, "skills", name);
    if (existsSync(join(dest, "SKILL.md"))) continue;
    if (existsSync(join(repo, ".claude", "skills", name, "SKILL.md"))) continue;
    const from = library && join(library, name);
    if (!from || !existsSync(join(from, "SKILL.md"))) {
      missing.push(name);
      continue;
    }
    cpSync(from, dest, { recursive: true });
    mkdirSync(join(repo, "skills", "references"), { recursive: true });
    for (const page of sharedPages(library, from))
      cpSync(join(library, "references", page), join(repo, "skills", "references", page));
    copied.push(name);
  }
  if (copied.length > 0) list(copied, repo, map);
  return { copied, missing };
}

/** Lists what was copied in skills/INDEX.md, and keeps prettier off other people's text. */
function list(copied, repo, map) {
  const index = join(repo, "skills", "INDEX.md");
  const text = existsSync(index) ? read(index) : INDEX;
  const why = (name) => map.skills.find((s) => s.name === name)?.why ?? "named by a card";
  const lines = copied.filter((n) => !text.includes(n)).map((n) => `- ${n}: ${why(n)}`);
  writeFileSync(index, `${text.trimEnd()}\n${existsSync(index) ? "" : "\n"}${lines.join("\n")}\n`);
  const ignore = join(repo, ".prettierignore");
  const ignored = existsSync(ignore) ? read(ignore) : "";
  if (/^\/?skills\/?\s*$/m.test(ignored) || !usesPrettier(repo)) return;
  writeFileSync(ignore, `${ignored && `${ignored.trimEnd()}\n`}skills/\n`);
}

const usesPrettier = (repo) =>
  existsSync(join(repo, ".prettierignore")) ||
  readdirSync(repo).some((f) => /^(\.prettierrc|prettier\.config)/.test(f)) ||
  (existsSync(join(repo, "package.json")) && read(join(repo, "package.json")).includes('"prettier"'));

function printPicks(picks) {
  for (const { id, added, skills } of picks) {
    console.log(`${id}: ${skills.join(", ") || "no skill fits"}`);
    for (const s of added) console.log(`  + ${s.name} (${s.because})`);
  }
}

function pick(file, map) {
  if (file.endsWith(".md")) {
    const added = pickFor(cardFrom(read(file)), map);
    for (const s of added) console.log(`- ${bulletOf(s)}  (${s.because})`);
    if (added.length === 0) console.log("nothing to add");
    return 0;
  }
  const plan = JSON.parse(read(file));
  printPicks(pickAll(plan, map));
  writeFileSync(file, `${JSON.stringify(plan, null, 2)}\n`);
  return 0;
}

function add(file, repo, library, map) {
  const cards = file.endsWith(".md") ? [cardFrom(read(file))] : JSON.parse(read(file)).cards;
  const names = cards.flatMap((c) => (c.skills ?? []).map(skillName).filter(Boolean));
  const r = addSkills(names, { repo, library, map });
  console.log(`copied into skills/: ${r.copied.join(", ") || "none, all there"}`);
  if (r.missing.length === 0) return 0;
  console.error(`not in ${relative(repo, library) || library}: ${r.missing.join(", ")}`);
  return 1;
}

function main([cmd, file]) {
  if (!["pick", "add"].includes(cmd) || !file) {
    console.error("usage: node skills.mjs pick|add <plan.json | CARD.md>");
    return 2;
  }
  const repo = resolve(".");
  const library = findLibrary(repo);
  if (!library) {
    console.error("no skills library on this machine: run `node install.mjs` in the Rachetari checkout");
    return 2;
  }
  const map = JSON.parse(read(join(library, "map.json")));
  return cmd === "pick" ? pick(resolve(file), map) : add(resolve(file), repo, library, map);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
