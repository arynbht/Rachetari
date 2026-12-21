// The CD template /setup writes (refit plan section 3 "CD", work package 3.5).
// Described in cd-template.md beside this file.
//
//   node cd-template.mjs [repo dir] [--dry-run]
//
// Only written when the repo deploys. Writes `.github/workflows/cd.kit.yml` when
// the repo already has a workflow of its own (any file but cd.yml), `cd.yml` when
// it has none. Never overwrites either: a kit file that already exists is left alone.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { detectEol, withEol } from "./eol.mjs";

// Same pins as the CI template (and this repo's own ci.yml).
const CHECKOUT = "actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0";
const PNPM = "pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4.3.0";
const NODE = "actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0";

// Files that say "this repo deploys somewhere".
const DEPLOY_FILES = [
  "Dockerfile",
  "fly.toml",
  "vercel.json",
  "netlify.toml",
  "wrangler.toml",
  "wrangler.json",
  "serverless.yml",
  "render.yaml",
  "app.yaml",
  "Procfile",
  "railway.json",
];
const DEPLOY_SCRIPTS = ["deploy", "deploy:staging", "deploy:production"];
const MIGRATE_SCRIPTS = ["migrate", "db:migrate", "migrate:deploy"];
const MIGRATE_DIRS = ["migrations", "prisma/migrations", "drizzle", "alembic"];

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
};

/** Whether the repo deploys, what with, and whether it has migrations. */
export function detectDeploy(dir) {
  const has = (f) => existsSync(join(dir, f));
  const manifest = has("package.json") ? (readJson(join(dir, "package.json")) ?? {}) : undefined;
  const scripts = manifest?.scripts ?? {};
  const files = DEPLOY_FILES.filter(has);
  const deployScripts = DEPLOY_SCRIPTS.filter((s) => s in scripts);
  const migrateScript = MIGRATE_SCRIPTS.find((s) => s in scripts);
  const migrateDir = MIGRATE_DIRS.find(has);
  const manager = !manifest
    ? undefined
    : has("pnpm-lock.yaml") || has("pnpm-workspace.yaml")
      ? "pnpm"
      : has("yarn.lock")
        ? "yarn"
        : "npm";
  return {
    deploys: files.length > 0 || deployScripts.length > 0,
    signals: [...files, ...deployScripts.map((s) => `script ${s}`)],
    node: Boolean(manifest),
    manager,
    nvmrc: has(".nvmrc"),
    // Per-environment script if the repo has one, else plain `deploy`, else a placeholder.
    deployScripts,
    migrateScript,
    migrations: Boolean(migrateScript || migrateDir),
  };
}

const run_ = (manager, script) => (manager === "npm" ? `npm run ${script}` : `${manager} run ${script}`);

function deployCommand(d, env) {
  if (d.node) {
    const own = `deploy:${env}`;
    if (d.deployScripts.includes(own)) return run_(d.manager, own);
    if (d.deployScripts.includes("deploy")) return run_(d.manager, "deploy");
  }
  return `echo "TODO - deploy to ${env} (the repo's deploy command goes here)" && exit 1`;
}

function migrateCommand(d) {
  if (d.node && d.migrateScript) return run_(d.manager, d.migrateScript);
  return `echo "TODO - run the repo's migrations against this environment" && exit 1`;
}

const indent = (n, text) =>
  text
    .split("\n")
    .map((l) => (l ? " ".repeat(n) + l : l))
    .join("\n");

function nodeSetup(d) {
  const install = { pnpm: "pnpm install --frozen-lockfile", yarn: "yarn install --frozen-lockfile", npm: "npm ci" };
  return [
    ...(d.manager === "pnpm" ? [`- name: Set up pnpm\n  uses: ${PNPM}`] : []),
    `- name: Set up Node\n  uses: ${NODE}\n  with:\n    ${d.nvmrc ? "node-version-file: .nvmrc" : "node-version: 22"}\n    cache: ${d.manager}`,
    `- name: Install\n  timeout-minutes: 8\n  run: ${install[d.manager]}`,
  ];
}

function job(d, env) {
  const prod = env === "production";
  const steps = [
    `- name: Checkout\n  uses: ${CHECKOUT}\n  with:\n    persist-credentials: false`,
    ...(prod
      ? [
          // A tag can sit on any branch; production only takes one that is on main.
          `- name: Tag must be on main\n  run: |\n    git fetch --no-tags origin main\n    git merge-base --is-ancestor "$GITHUB_SHA" origin/main || { echo "::error::$GITHUB_REF_NAME is not on main"; exit 1; }`,
        ]
      : []),
    ...(d.node ? nodeSetup(d) : []),
    ...(d.migrations
      ? [
          `- name: Migrate ${env}${prod ? " (runs only after production approval)" : ""}\n  run: ${migrateCommand(d)}`,
        ]
      : []),
    `- name: Deploy ${env}\n  env:\n    DEPLOY_ENV: ${env}\n  run: ${deployCommand(d, env)}`,
  ];
  // The job's `environment:` is what holds the secrets and, for production, the approval.
  return `  deploy-${env}:
    name: deploy-${env}
    if: ${prod ? "startsWith(github.ref, 'refs/tags/v')" : "github.ref == 'refs/heads/staging'"}
    runs-on: ubuntu-latest
    timeout-minutes: 20
    # Secrets and, for production, required reviewers live on this GitHub environment.
    environment: ${env}
    steps:
${steps.map((s) => indent(6, s)).join("\n")}
`;
}

/** The workflow text for a detected repo. */
export function renderWorkflow(d) {
  return `# Kit CD template. Deploys on a push to staging (staging environment) and on a v* tag
# on main (production environment).
#
# - Migrations run only here, never from an agent session${d.migrations ? "" : " (this repo showed none; the step is left out)"}.
# - Production waits for approval: add required reviewers to the \`production\` environment
#   (Settings > Environments). The migration step is inside that job, so it waits too.
# - Deploy and database credentials are secrets of the \`staging\` and \`production\`
#   environments. They are not repository secrets, not in \`.env\`, and not in any agent session.
# - Fill in the TODO lines, and map each secret under \`env:\` of the step that needs it.
name: CD

on:
  push:
    branches: [staging]
    tags: ["v*"]

permissions:
  contents: read

# Deploys queue behind each other and are never cancelled half way.
concurrency:
  group: \${{ github.workflow }}-\${{ github.ref_type == 'tag' && 'production' || 'staging' }}
  cancel-in-progress: false

jobs:
${job(d, "staging")}
${job(d, "production")}`;
}

export function run(dir, { dryRun = false } = {}) {
  const d = detectDeploy(dir);
  const out = [];
  if (!d.deploys) {
    out.push(
      "This repo does not deploy (no deploy script, Dockerfile, fly/vercel/netlify/wrangler config...): no CD template written.",
    );
    return { status: "ok", written: false, lines: out, deploy: d };
  }
  const workflows = join(dir, ".github", "workflows");
  const existing = existsSync(workflows) ? readdirSync(workflows).filter((f) => /\.ya?ml$/.test(f)) : [];
  const name = existing.some((f) => f !== "cd.yml" && f !== "cd.kit.yml") ? "cd.kit.yml" : "cd.yml";
  const target = join(workflows, name);
  if (existing.includes(name)) {
    out.push(`.github/workflows/${name} already exists, left as it is.`);
    return { status: "ok", written: false, lines: out, deploy: d };
  }
  if (!dryRun) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, withEol(renderWorkflow(d), detectEol(dir)));
  }
  out.push(
    `.github/workflows/${name} ${dryRun ? "would be written" : "written"} (deploy signals: ${d.signals.join(", ")})${name === "cd.kit.yml" ? "; beside your workflows, not over them: compare, then merge by hand" : ""}`,
    "Checklist: create the `staging` and `production` environments, add required reviewers to production, put deploy and database secrets on the environments only.",
  );
  if (!d.migrations) out.push("No migrations found: the migrate step was left out.");
  return { status: "ok", written: !dryRun, lines: out, deploy: d };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith("--")) ?? ".";
  for (const line of run(resolve(dir), { dryRun: args.includes("--dry-run") }).lines) console.log(line);
}
