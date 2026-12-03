# `rachetari.json`

The repo's committed settings for the line: how much a run may hand you to review,
which paths always need you, which model and effort each role runs at, and the CI and
branch policy. `/setup` writes it with
`node ${CLAUDE_SKILL_DIR}/rachetari-json.mjs` (refit plan section 3, work package 3.1).
Per-device settings live in `~/.rachetari/machine.json` instead, never here.

## Format, version 1

```json
{
  "version": 1,
  "kit": "0.1.0",
  "reviewBudget": { "linesPerRun": 1500, "cardsPerRun": 5, "minutesPerDay": 45 },
  "riskPaths": { "auth": ["**/auth/**", "**/*auth*"], "...": [] },
  "models": {
    "budget": "medium",
    "roles": {
      "planner": { "model": "sonnet", "effort": "high" },
      "builder": { "model": "sonnet", "effort": "medium" },
      "reviewer": { "model": "opus", "effort": "high" }
    }
  },
  "ci": { "policy": "cheap" },
  "branches": { "staging": true }
}
```

| Key                         | Type                                   | Default                     | Meaning                                                                                                                         |
| --------------------------- | -------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `version`                   | number                                 | `1`                         | Format of this file. A kit that reads a higher number than it writes leaves the file alone and says so.                        |
| `kit`                       | string                                 | the kit's version           | Which kit last wrote the file. Set on every run.                                                                                |
| `reviewBudget.linesPerRun`  | whole number > 0                       | `1500`                      | A run stops when its reviewable lines reach this (about five 300-line cards).                                                   |
| `reviewBudget.cardsPerRun`  | whole number > 0                       | `5`                         | A run stops after this many cards.                                                                                              |
| `reviewBudget.minutesPerDay`| whole number > 0                       | `45`                        | Your review time a day (section 2's target).                                                                                    |
| `riskPaths.auth`            | glob list                              | auth folders and files      | A card touching any risk path is `needs-you` and never runs unattended.                                                         |
| `riskPaths.personalData`    | glob list                              | `pii`, `privacy` folders    | Personal data. Repo-specific: add your own paths.                                                                               |
| `riskPaths.migrations`      | glob list                              | migration folders, `*.sql`  | Schema and data migrations.                                                                                                     |
| `riskPaths.contracts`       | glob list                              | `contracts/`, proto, OpenAPI, GraphQL | Public contracts and schemas.                                                                                         |
| `riskPaths.ciAgentConfig`   | glob list                              | `.github/`, `.claude/`, `CLAUDE.md`, `AGENTS.md`, this file | CI and agent config.                                                                            |
| `riskPaths.dependencies`    | glob list                              | manifests and lockfiles     | Dependency changes, for npm, pnpm, yarn, Python, Go, Rust and Ruby.                                                             |
| `models.budget`             | `large` \| `medium` \| `small`         | `medium`                    | The budget level. It picks the model and effort of every role you haven't set yourself.                                         |
| `models.roles.planner`      | `{ model, effort }`                    | sonnet, high                | Writes the plan and cards (`/plan`).                                                                                            |
| `models.roles.builder`      | `{ model, effort }`                    | sonnet, medium              | Builds one card.                                                                                                                |
| `models.roles.reviewer`     | `{ model, effort }`                    | opus, high                  | The fresh reviewer.                                                                                                             |
| `ci.policy`                 | string                                 | `cheap`                     | Section 3's CI table: nothing on drafts, one Ubuntu job on ready PRs, the full matrix on `staging`.                             |
| `branches.staging`          | boolean                                | `true`                      | Whether the repo uses a `staging` branch between `develop` and `main`.                                                          |

`model` is a Claude Code model name or alias (`opus`, `sonnet`, `haiku`, or a full id).
`effort` is `low`, `medium`, `high`, `xhigh` or `max`.

The budget levels, as role → model, effort:

| Role       | `large`    | `medium`       | `small`        |
| ---------- | ---------- | -------------- | -------------- |
| `planner`  | opus, high | sonnet, high   | sonnet, medium |
| `builder`  | opus, high | sonnet, medium | sonnet, low    |
| `reviewer` | opus, high | opus, high     | sonnet, high   |

The script also checks the values above and prints each one the runner couldn't use as a
problem (exit code 1). It never fixes them for you.

## Re-runs replace only the defaults they recognise

Every default the kit has ever written is kept in `rachetari-defaults.mjs`, one
generation per kit version. On a re-run, for each key the kit knows:

- **Missing:** added with today's default.
- **Equal to a default from any generation:** replaced with today's default. A role
  counts as one value (model and effort together), and its default follows
  `models.budget`: set the budget to `large` and every role you haven't changed moves
  to `large`'s.
- **Anything else:** yours, and kept. A glob list counts as one value, so once you edit
  a list, later kits no longer add their new globs to it; the report names it.

Keys the kit doesn't know are kept as they are, in place. `version` and `kit` are
always rewritten. A file that isn't a JSON object, or has a higher `version`, is left
untouched (exit code 2). A run that changes nothing doesn't rewrite the file.

The script prints what it did: written, updated or unchanged; keys added, kit defaults
replaced, values kept as yours, and problems. `--dry-run` prints the same without
writing.

## Adding keys (later work packages)

- Add the key to the **last** generation's `values` in `rachetari-defaults.mjs`, add
  its check to `checkConfig` in `rachetari-json.mjs`, and add its row to the table
  above. A test fails if a key `/setup` writes isn't named here.
- Group keys under one top-level object per area (`branches`, `ci`, `worktrees`,
  `cd`, ...). Objects merge key by key; anything else (number, string, list) is
  compared as one value.
- To **change** a default that has been released, add a new generation with a new kit
  version at the end of `GENERATIONS` and raise `KIT_VERSION`. Never edit or delete an
  old generation: a re-run would stop recognising its values and keep them as yours.
- Raise `version` only when old readers would misread the file (a key renamed or its
  meaning changed), never for an added key.
