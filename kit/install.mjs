#!/usr/bin/env node
// `pnpm kit:install` (refit work package 3.7, step 1): installs or replaces this
// machine's copy of the setup kit and stamps it with `.kit-version`.
// The target defaults to ~/.claude; override with --target <dir> or RACHETARI_KIT_TARGET.
// The copy goes to <target>/skills/setup. Test files are not copied.
// The command skills (card, park, done, handoff, pickup, no-comments, plan) are also copied, each to
// <target>/skills/<name>/ and stamped the same way, so a repo that gitignores
// `.claude/skills/` can still use them (WP 3.12). A folder there that the kit did not
// stamp is somebody else's: it is left alone and reported as "foreign", with a warning that
// says what is out of date and how to switch to the kit's copy.
// Usage: node kit/install.mjs [--target <dir>] [--check] [--apply <repo>]
//   (no flag)       install or replace the machine's copy, then stamp it
//   --check         report whether the installed copy and the commands are current; writes nothing
//   --apply <repo>  re-apply the file templates to a repo: write what is missing, leave
//                   identical files, and put a `<name>.kit.<ext>` copy beside files that differ
// Exit: 0 done / current; 1 --check found a missing or stale copy; 2 bad arguments.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { detectEol, withEol } from "./setup/eol.mjs";

export const STAMP = ".kit-version";
export const SOURCE = fileURLToPath(new URL("./setup", import.meta.url));
/** The skills library `/setup` copies areas from, and `/plan` reads to draw looks. */
export const LIBRARY = fileURLToPath(new URL("../skills", import.meta.url));
// Templates that are whole files in a repo (the others are sections of a file), as
// [template name, path in the repo, opt-in marker]. The card template lives at
// cards/TEMPLATE.md, as /setup (SKILL.md) and smoke.mjs place it. A template with a
// marker belongs to one of /setup's opt-ins: it is applied only when the marker path
// exists in the repo, so a minimal install stays minimal.
export const FILE_TEMPLATES = [
  ["BACKLOG.md", "BACKLOG.md"],
  ["CARD.md", "cards/TEMPLATE.md"],
  ["CHECKLIST.md", "CHECKLIST.md", "CHECKLIST.md"],
  // The day doc template and the /plan skill (WP 3.11). The skill's files go to
  // .claude/skills/plan/, like the other commands.
  ["days/DAY.md", "days/DAY.md", "days"],
  ["skills/plan/SKILL.md", ".claude/skills/plan/SKILL.md"],
  ["skills/plan/plan.mjs", ".claude/skills/plan/plan.mjs"],
  ["skills/plan/skills.mjs", ".claude/skills/plan/skills.mjs"],
  ["skills/plan/looks.mjs", ".claude/skills/plan/looks.mjs"],
  // The runner's role files (trial F6, F28): project-neutral, the commands come from the
  // brief, which the runner fills from rachetari.json.
  // Prefixed, so a repo's own builder.md or reviewer.md is left alone.
  ["agents/builder.md", ".claude/agents/rachetari-builder.md"],
  ["agents/reviewer.md", ".claude/agents/rachetari-reviewer.md"],
];

/** The command skills that are also installed at user level, from templates/skills/<name>. */
export const COMMANDS = ["card", "park", "done", "handoff", "pickup", "no-comments", "plan"];

/** A name for `dir`'s backup, outside skills/, where Claude would load it as a skill too. */
function backupOf(dir, target) {
  const at = (n) => join(resolve(target), `${basename(dir)}.old${n > 1 ? n : ""}`);
  let n = 1;
  while (existsSync(at(n))) n++;
  return at(n);
}

/** What a skills folder of someone else's lacks, or "" when it holds the whole library. */
function libraryGap(dest, library) {
  const files = listFiles(library);
  const has = (f) => existsSync(join(dest, f));
  // A copy made by hand on Windows may differ in line endings alone.
  const text = (dir, f) => readFileSync(join(dir, f), "utf8").replaceAll("\r\n", "\n");
  const missing = files.filter((f) => !has(f));
  const older = files.filter((f) => has(f) && text(dest, f) !== text(library, f));
  const counts = [
    ...(missing.length ? [`missing ${missing.length} of the library's ${files.length} files`] : []),
    ...(older.length ? [`${older.length} out of date or changed`] : []),
  ].join(", ");
  return missing.includes("map.json")
    ? `${counts}. Without its map.json, /plan can't pick skills for your cards`
    : counts;
}

/**
 * The warning for folders the kit did not put there and so did not update, or undefined.
 * `commands` are names, as in installCommands().foreign.
 */
export function foreignWarning({ target = defaultTarget(), commands = [], library = LIBRARY } = {}) {
  const lib = checkLibrary({ target, library });
  const gap = lib.state === "foreign" ? libraryGap(lib.dest, library) : "";
  const folders = [
    ...commands.map((name) => ({ dir: commandDir(target, name), what: `/${name} may be an old version` })),
    ...(gap ? [{ dir: lib.dest, what: gap }] : []),
  ];
  if (folders.length === 0) return undefined;
  return [
    `Warning: ${folders.length === 1 ? "this folder was" : "these folders were"} NOT updated, because this installer didn't put ${folders.length === 1 ? "it" : "them"} there:`,
    ...folders.map((f) => `  ${f.dir}\n    ${f.what}.`),
    "To get this version, move the old one aside as a backup, then install again:",
    ...folders.map((f) => `  mv "${f.dir}" "${backupOf(f.dir, target)}"`),
    "If it is your own on purpose, leave it.",
  ].join("\n");
}

/** "BACKLOG.md" -> "BACKLOG.kit.md": the kit copy goes beside the file as name.kit.ext. */
export const kitName = (rel) => rel.replace(/(\.[^./]+)$/, ".kit$1");

export const defaultTarget = (env = process.env) =>
  env.RACHETARI_KIT_TARGET || join(homedir(), ".claude");
export const installDir = (target) => join(resolve(target), "skills", "setup");

const shipped = (rel) => !rel.endsWith(".test.ts") && rel !== STAMP;

/** Sorted relative paths (forward slashes) of the files the kit ships under `dir`. */
export function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split("\\").join("/"))
    .filter(shipped)
    .sort();
}

/** One hash over the names and bytes of the shipped files. */
export function hashDir(dir) {
  const h = createHash("sha256");
  for (const rel of listFiles(dir)) {
    h.update(rel + "\0");
    h.update(readFileSync(join(dir, rel)));
    h.update("\0");
  }
  return h.digest("hex");
}

export function readStamp(dest) {
  try {
    return JSON.parse(readFileSync(join(dest, STAMP), "utf8"));
  } catch {
    return null;
  }
}

function replaceWith(source, dest) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const rel of listFiles(source)) {
    mkdirSync(dirname(join(dest, rel)), { recursive: true });
    cpSync(join(source, rel), join(dest, rel));
  }
  const stamp = { hash: hashDir(source), installed: new Date().toISOString() };
  writeFileSync(join(dest, STAMP), JSON.stringify(stamp, null, 2) + "\n");
  return { dest, ...stamp };
}

/** Install or replace the copy at <target>/skills/setup and stamp it. */
export const install = ({ target = defaultTarget(), source = SOURCE } = {}) =>
  replaceWith(source, installDir(target));

export const libraryDir = (target) => join(resolve(target), "kit-skills");

/** "current", "missing", "stale" or "foreign" (a folder with other files the kit did not stamp). */
export function checkLibrary({ target = defaultTarget(), library = LIBRARY } = {}) {
  const dest = libraryDir(target);
  if (!existsSync(dest)) return { dest, state: "missing" };
  const same = hashDir(dest) === hashDir(library);
  if (!readStamp(dest)) return { dest, state: same ? "stale" : "foreign" };
  return { dest, state: same ? "current" : "stale" };
}

/** Install or replace the skills library, unless a folder of someone else's is there. */
export function installLibrary({ target = defaultTarget(), library = LIBRARY } = {}) {
  const { dest, state } = checkLibrary({ target, library });
  if (state !== "foreign") replaceWith(library, dest);
  return { dest, installed: state !== "foreign" };
}

/** "current", "missing" or "stale". Compares the stamp and the installed files to the source. */
export function check({ target = defaultTarget(), source = SOURCE } = {}) {
  const dest = installDir(target);
  const stamp = readStamp(dest);
  if (!stamp) return { dest, state: "missing" };
  const want = hashDir(source);
  if (stamp.hash !== want) return { dest, state: "stale", why: "kit has changed since install" };
  if (hashDir(dest) !== want) return { dest, state: "stale", why: "installed files were edited" };
  return { dest, state: "current" };
}

export const commandDir = (target, name) => join(resolve(target), "skills", name);
const commandSource = (source, name) => join(source, "templates", "skills", name);

/**
 * Install or replace each command skill at <target>/skills/<name>/, stamped. A folder
 * without our stamp is left alone. Returns { installed, foreign } (command names).
 */
export function installCommands({ target = defaultTarget(), source = SOURCE } = {}) {
  const out = { installed: [], foreign: [] };
  for (const name of COMMANDS) {
    const from = commandSource(source, name);
    if (!existsSync(from)) continue;
    const dest = commandDir(target, name);
    if (existsSync(dest) && !readStamp(dest)) {
      out.foreign.push(name);
      continue;
    }
    replaceWith(from, dest);
    out.installed.push(name);
  }
  return out;
}

/** Per command: "current", "missing", "stale" or "foreign" (a folder the kit did not stamp). */
export function checkCommands({ target = defaultTarget(), source = SOURCE } = {}) {
  const out = [];
  for (const name of COMMANDS) {
    const from = commandSource(source, name);
    if (!existsSync(from)) continue;
    const dest = commandDir(target, name);
    const stamp = readStamp(dest);
    let state = "current";
    if (!existsSync(dest)) state = "missing";
    else if (!stamp) state = "foreign";
    else if (stamp.hash !== hashDir(from) || hashDir(dest) !== stamp.hash) state = "stale";
    out.push({ name, dest, state });
  }
  return out;
}

/** True when the repo's .gitignore ignores `.claude/skills/` (or all of `.claude/`). */
export function ignoresRepoSkills(repo) {
  try {
    return readFileSync(join(resolve(repo), ".gitignore"), "utf8")
      .split(/\r?\n/)
      .some((l) => /^\/?\.claude(\/skills)?\/?$/.test(l.trim()));
  } catch {
    return false;
  }
}

/**
 * Re-apply whole-file templates to a repo; differing files get a `.kit` copy beside them.
 * A command skill under `.claude/skills/<name>/` is skipped (listed in `skipped`) when the
 * repo gitignores `.claude/skills/` or the user-level copy in `target` is current. An
 * opt-in template whose marker the repo lacks is left out (listed in `notOptedIn`).
 */
export function applyTemplates({ repo, source = SOURCE, target = defaultTarget() }) {
  const out = { written: [], same: [], kit: [], skipped: [], notOptedIn: [] };
  const userLevel = new Map(checkCommands({ target, source }).map((c) => [c.name, c.state]));
  const ignored = ignoresRepoSkills(repo);
  const eol = detectEol(resolve(repo));
  for (const [name, rel, marker] of FILE_TEMPLATES) {
    const from = join(source, "templates", name);
    if (!existsSync(from)) continue;
    if (marker && !existsSync(join(resolve(repo), marker))) {
      out.notOptedIn.push(rel);
      continue;
    }
    const command = /^\.claude\/skills\/([^/]+)\//.exec(rel)?.[1];
    if (command && (ignored || userLevel.get(command) === "current")) {
      out.skipped.push(rel);
      continue;
    }
    const to = join(resolve(repo), rel);
    const want = Buffer.from(withEol(readFileSync(from, "utf8"), eol));
    if (!existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, want);
      out.written.push(rel);
    } else if (withEol(readFileSync(to, "utf8"), "lf") === withEol(want.toString(), "lf")) {
      out.same.push(rel);
    } else {
      writeFileSync(join(dirname(to), basename(kitName(rel))), want);
      out.kit.push(kitName(rel));
    }
  }
  return out;
}

function main(argv) {
  let v;
  try {
    v = parseArgs({
      args: argv,
      options: {
        target: { type: "string" },
        check: { type: "boolean", default: false },
        apply: { type: "string" },
      },
    }).values;
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  const target = v.target ?? defaultTarget();
  if (v.apply) {
    const r = applyTemplates({ repo: v.apply, target });
    console.log(
      `written: ${r.written.join(", ") || "none"}; same: ${r.same.join(", ") || "none"}; ` +
        `differs (see .kit copy): ${r.kit.join(", ") || "none"}` +
        (r.skipped.length ? `; skipped (gitignored, or the user-level copy is current): ${r.skipped.join(", ")}` : "") +
        (r.notOptedIn.length ? `; not opted in (left out): ${r.notOptedIn.join(", ")}` : ""),
    );
    return 0;
  }
  if (v.check) {
    const r = check({ target });
    console.log(`${r.dest}: ${r.state}${r.why ? ` (${r.why})` : ""}`);
    const cmds = checkCommands({ target });
    for (const c of cmds) console.log(`${c.dest}: ${c.state}`);
    const lib = checkLibrary({ target });
    console.log(`${lib.dest}: ${lib.state}`);
    const behind = [r, ...cmds, lib].some((c) => c.state === "missing" || c.state === "stale");
    if (behind) console.log("run: pnpm kit:install");
    const commands = cmds.filter((c) => c.state === "foreign").map((c) => c.name);
    const warning = foreignWarning({ target, commands });
    if (warning) console.log(warning);
    return behind ? 1 : 0;
  }
  const r = install({ target });
  console.log(`installed ${r.dest} (${r.hash.slice(0, 12)})`);
  const c = installCommands({ target });
  console.log(`commands installed to ${join(resolve(target), "skills")}: ${c.installed.join(", ") || "none"}`);
  const lib = installLibrary({ target });
  if (lib.installed) console.log(`skills library installed to ${lib.dest}`);
  // Last, so install.mjs can show it on its own after everything else.
  const warning = foreignWarning({ target, commands: c.foreign });
  if (warning) console.log(warning);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
