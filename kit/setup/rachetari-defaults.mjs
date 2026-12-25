// The defaults /setup writes into a repo's rachetari.json (refit plan section 3,
// work package 3.1), and every earlier generation of them. A re-run replaces a
// value only when it equals one of these, so a value the owner changed is kept.
// Described in rachetari-json.md beside this file.

/** Version of the rachetari.json format. Raise it only for a change old readers would misread. */
export const FORMAT_VERSION = 1;

/** The kit version written into rachetari.json's `kit` marker. */
export const KIT_VERSION = "0.2.0";

/** The `--budget` option's short names and the reviewBudget key each sets. */
export const BUDGET_OPTION_KEYS = { lines: "linesPerRun", cards: "cardsPerRun", minutes: "minutesPerDay" };

/** The check commands `commands` may override. */
export const COMMAND_NAMES = ["lint", "typecheck", "tests"];

/** Permission modes that skip checks: never valid in `agentPermissions.mode`. */
export const FORBIDDEN_MODES = ["bypassPermissions", "dangerously-skip-permissions"];

export const BUDGET_LEVELS = ["large", "medium", "small"];
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

/**
 * One generation of defaults: the values, and the model and effort per role for
 * each budget level. To change a default, add a new generation at the end with
 * the new kit version; never edit or delete an old one, or re-runs stop
 * recognising it. A later work package that only adds keys edits the last
 * generation in place, before its kit version is released.
 */
export const GENERATIONS = [
  {
    kit: "0.1.0",
    values: {
      reviewBudget: { linesPerRun: 1500, cardsPerRun: 5, minutesPerDay: 45 },
      riskPaths: {
        auth: ["**/auth/**", "**/*auth*"],
        personalData: ["**/pii/**", "**/personal-data/**", "**/privacy/**"],
        migrations: ["**/migrations/**", "**/migrate/**", "**/*.sql"],
        contracts: [
          "**/contracts/**",
          "**/*.proto",
          "**/openapi.*",
          "**/*.graphql",
        ],
        ciAgentConfig: [
          ".github/**",
          ".claude/**",
          "**/CLAUDE.md",
          "**/AGENTS.md",
          "rachetari.json",
        ],
        dependencies: [
          "**/package.json",
          "**/pnpm-lock.yaml",
          "**/package-lock.json",
          "**/yarn.lock",
          "pnpm-workspace.yaml",
          "**/.npmrc",
          "**/requirements*.txt",
          "**/pyproject.toml",
          "**/poetry.lock",
          "**/uv.lock",
          "**/go.mod",
          "**/go.sum",
          "**/Cargo.toml",
          "**/Cargo.lock",
          "**/Gemfile",
          "**/Gemfile.lock",
        ],
      },
      models: { budget: "medium" },
      ci: { policy: "cheap" },
      branches: { staging: true },
      // The integration branch: the only one the runner merges low cards into locally
      // and pushes. A trunk-based repo sets "main"; any other base gets PRs only.
      integration: "develop",
      // Runner overrides (WP 4.9 / 4.10). The mode is the runner's own default; `commands`
      // is empty so the runner's built-in lint, typecheck and test commands apply.
      agentPermissions: { mode: "acceptEdits" },
      commands: {},
    },
    roles: {
      large: {
        planner: { model: "opus", effort: "high" },
        builder: { model: "opus", effort: "high" },
        reviewer: { model: "opus", effort: "high" },
      },
      medium: {
        planner: { model: "sonnet", effort: "high" },
        builder: { model: "sonnet", effort: "medium" },
        reviewer: { model: "opus", effort: "high" },
      },
      small: {
        planner: { model: "sonnet", effort: "medium" },
        builder: { model: "sonnet", effort: "low" },
        reviewer: { model: "sonnet", effort: "high" },
      },
    },
  },
];

// The defaults are plain JSON data.
export const clone = (value) => JSON.parse(JSON.stringify(value));

// Kit 0.2.0 (docs/evaluation-2026-12-21.md, change 3): the auth risk path names auth
// folders and files, so `author.ts`, `authorize` and `authoring.md` no longer need the
// owner. Everything else is the previous generation's.
const previous = GENERATIONS.at(-1);
GENERATIONS.push({
  kit: "0.2.0",
  values: {
    ...clone(previous.values),
    riskPaths: {
      ...clone(previous.values.riskPaths),
      auth: [
        "**/auth/**",
        "**/oauth/**",
        "**/auth.*",
        "**/auth-*",
        "**/auth_*",
        "**/*.auth.*",
        "**/*-auth.*",
        "**/*_auth.*",
        "**/oauth.*",
      ],
    },
  },
  roles: clone(previous.roles),
});

/** The current defaults in full, with roles taken from the given budget level. */
export function currentDefaults(budget) {
  const gen = GENERATIONS.at(-1);
  const level = BUDGET_LEVELS.includes(budget) ? budget : gen.values.models.budget;
  const values = clone(gen.values);
  values.models = { ...values.models, roles: clone(gen.roles[level]) };
  return values;
}
