#!/usr/bin/env node
// `pnpm kit:install` (refit work package 3.7, step 1): installs or replaces this
// machine's copy of the setup kit and stamps it with `.kit-version`.
// The target defaults to ~/.claude; override with --target <dir> or RACHETARI_KIT_TARGET.
// The copy goes to <target>/skills/setup. Test files are not copied.
// Usage: node kit/install.mjs [--target <dir>] [--check] [--apply <repo>]
//   (no flag)       install or replace the machine's copy, then stamp it
//   --check         report whether the installed copy is current; writes nothing
//   --apply <repo>  re-apply the file templates to a repo: write what is missing, leave
//                   identical files, and put a `<name>.kit.<ext>` copy beside files that differ
// Exit: 0 done / current; 1 --check found a missing or stale copy; 2 bad arguments.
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

export const STAMP = ".kit-version";
export const SOURCE = fileURLToPath(new URL("./setup", import.meta.url));
// Templates that are whole files in a repo (the others are sections of a file), as
// [template name, path in the repo]. The card template lives at cards/TEMPLATE.md, as
// /setup (SKILL.md) and smoke.mjs place it.
export const FILE_TEMPLATES = [
  ["BACKLOG.md", "BACKLOG.md"],
  ["CARD.md", "cards/TEMPLATE.md"],
  ["CHECKLIST.md", "CHECKLIST.md"],
  // The day doc template and the /plan skill (WP 3.11). The skill's files go to
  // .claude/skills/plan/, like the other commands.
  ["days/DAY.md", "days/DAY.md"],
  ["skills/plan/SKILL.md", ".claude/skills/plan/SKILL.md"],
  ["skills/plan/plan.mjs", ".claude/skills/plan/plan.mjs"],
];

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

/** Install or replace the copy at <target>/skills/setup and stamp it. */
export function install({ target = defaultTarget(), source = SOURCE } = {}) {
  const dest = installDir(target);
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

/** Re-apply whole-file templates to a repo; differing files get a `.kit` copy beside them. */
export function applyTemplates({ repo, source = SOURCE }) {
  const out = { written: [], same: [], kit: [] };
  for (const [name, rel] of FILE_TEMPLATES) {
    const from = join(source, "templates", name);
    if (!existsSync(from)) continue;
    const to = join(resolve(repo), rel);
    const want = readFileSync(from);
    if (!existsSync(to)) {
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, want);
      out.written.push(rel);
    } else if (readFileSync(to).equals(want)) {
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
    const r = applyTemplates({ repo: v.apply });
    console.log(
      `written: ${r.written.join(", ") || "none"}; same: ${r.same.join(", ") || "none"}; ` +
        `differs (see .kit copy): ${r.kit.join(", ") || "none"}`,
    );
    return 0;
  }
  if (v.check) {
    const r = check({ target });
    console.log(`${r.dest}: ${r.state}${r.why ? ` (${r.why})` : ""}`);
    if (r.state !== "current") console.log("run: pnpm kit:install");
    return r.state === "current" ? 0 : 1;
  }
  const r = install({ target });
  console.log(`installed ${r.dest} (${r.hash.slice(0, 12)})`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
