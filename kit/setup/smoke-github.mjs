#!/usr/bin/env node
// Opt-in real-GitHub half of the /setup smoke test (refit work package 3.9). Runs the
// setup steps on a fixture pushed to one scratch GitHub repo you own, then opens one PR
// with the CI template. It takes the develop flow and every scripted opt-in. It pushes
// `main` once (the fixture) and `chore/kit-setup`; branches.mjs creates `develop` and
// `staging` and applies the rulesets for real.
// Use only a repo made for this: it never deletes anything and never changes visibility.
// The fixture has no local paths, emails or names in it.
//
// Usage: node smoke-github.mjs <owner/repo> <empty|existing> [--keep]
//   empty:    README only at first; a tiny node project is added after /setup, then the
//             CI template is run again (an empty repo has no stack, so no CI before that)
//   existing: README plus a tiny node project from the start
// RACHETARI_HOME points into the scratch folder, so ~/.rachetari is never written.
// Prints each step's output and the PR URL; measure the CI run afterwards with
//   node scripts/ci-minutes.mjs <owner/repo> --run <id>
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { OPT_IN_STEPS, STEPS, sh, write, writeKit, writeOptIns } from "./smoke.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const [slug, kind] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!/^[\w.-]+\/[\w.-]+$/.test(slug ?? "") || !["empty", "existing"].includes(kind)) {
  console.error("usage: node smoke-github.mjs <owner/repo> <empty|existing> [--keep]");
  process.exit(2);
}

const code = (dir) => {
  write(dir, "package.json", `${JSON.stringify({ name: "scratch-fixture", version: "1.0.0", private: true, scripts: { lint: "node --check src/index.js", test: "node --test" } }, null, 2)}\n`);
  write(dir, "package-lock.json", `${JSON.stringify({ name: "scratch-fixture", version: "1.0.0", lockfileVersion: 3, requires: true, packages: { "": { name: "scratch-fixture", version: "1.0.0" } } }, null, 2)}\n`);
  write(dir, "src/index.js", "export const add = (a, b) => a + b;\n");
  write(dir, "src/index.test.js", 'import test from "node:test";\nimport assert from "node:assert";\nimport { add } from "./index.js";\ntest("add", () => assert.equal(add(1, 2), 3));\n');
};

const root = mkdtempSync(join(tmpdir(), "rachetari-smoke-gh-"));
const repo = join(root, "repo");
const home = join(root, "home");
mkdirSync(repo);
mkdirSync(home);
const env = { RACHETARI_HOME: home };
const git = (...a) => sh("git", a, repo, env);
const say = (label, r) => console.log(`$ ${label}  (exit ${r.code})\n${r.out}`);
const started = Date.now();

write(repo, "README.md", "# scratch fixture\n");
if (kind === "existing") code(repo);
git("init", "-q", "-b", "main");
git("remote", "add", "origin", `https://github.com/${slug}.git`);
git("add", "-A");
git("commit", "-q", "-m", "seed");
say("git push origin main", git("push", "-q", "origin", "main"));

git("switch", "-q", "-c", "chore/kit-setup");
writeKit(repo);
writeOptIns(repo);
for (const [script, args] of [...STEPS, ...OPT_IN_STEPS]) say(`node ${script} ${args.join(" ")}`, sh(process.execPath, [join(HERE, script), ...args], repo, env));
say("install.mjs --apply", sh(process.execPath, [join(HERE, "..", "install.mjs"), "--apply", repo], repo, env));
if (kind === "empty") {
  code(repo);
  say("node ci-template.mjs (after code was added)", sh(process.execPath, [join(HERE, "ci-template.mjs")], repo, env));
}
git("add", "-A");
say("git commit", git("commit", "-q", "-m", "chore(kit): set up the direction kit"));
say("git push origin chore/kit-setup", git("push", "-q", "origin", "chore/kit-setup"));
say(
  "gh pr create",
  sh("gh", ["pr", "create", "--repo", slug, "--base", "main", "--head", "chore/kit-setup", "--title", "chore(kit): set up the direction kit", "--body", "Scratch PR from the /setup smoke test."], repo, env),
);
console.log(`setup and PR took ${((Date.now() - started) / 1000).toFixed(1)} s`);
if (!process.argv.includes("--keep")) rmSync(root, { recursive: true, force: true });
