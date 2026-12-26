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
  "kit": "0.2.0",
  "reviewBudget": { "linesPerRun": 1500, "cardsPerRun": 5, "minutesPerDay": 45 },
  "riskPaths": { "auth": ["**/auth/**", "**/oauth/**", "**/auth.*", "..."], "...": [] },
  "models": {
    "budget": "medium",
    "roles": {
      "planner": { "model": "sonnet", "effort": "high" },
      "builder": { "model": "sonnet", "effort": "medium" },
      "reviewer": { "model": "opus", "effort": "high" }
    }
  },
  "ci": { "policy": "cheap" },
  "branches": { "staging": true },
  "integration": "develop",
  "agentPermissions": { "mode": "acceptEdits" },
  "commands": {}
}
```

| Key                         | Type                                   | Default                     | Meaning                                                                                                                         |
| --------------------------- | -------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `version`                   | number                                 | `1`                         | Format of this file. A kit that reads a higher number than it writes leaves the file alone and says so.                        |
| `kit`                       | string                                 | the kit's version           | Which kit last wrote the file. Set on every run.                                                                                |
| `reviewBudget.linesPerRun`  | whole number > 0                       | `1500`                      | Your reading in one run: once the pull requests it opened add up to this many lines, cards that would open another wait for the next run. Cards that merge by themselves never count. |
| `reviewBudget.cardsPerRun`  | whole number > 0                       | `5`                         | The same, in pull requests. |
| `reviewBudget.minutesPerDay`| whole number > 0                       | `45`                        | Your review time a day (section 2's target).                                                                                    |
| `riskPaths.auth`            | glob list                              | auth folders and files      | A card touching any risk path is `needs-you`: a run builds and reviews it, then opens a PR and never merges it. Kit 0.2.0 names `auth/` and `oauth/` folders and files named `auth.*`, `auth-*`, `auth_*`, `*.auth.*`, `*-auth.*`, `*_auth.*` and `oauth.*`; kit 0.1.0's `**/*auth*` also caught `author.ts`. |
| `riskPaths.personalData`    | glob list                              | `pii`, `privacy` folders    | Personal data. Repo-specific: add your own paths.                                                                               |
| `riskPaths.migrations`      | glob list                              | migration folders, `*.sql`  | Schema and data migrations. A risky file has to be named in the card; a migration may also sit in a folder the card names. |
| `riskPaths.contracts`       | glob list                              | `contracts/`, proto, OpenAPI, GraphQL | Public contracts and schemas.                                                                                         |
| `riskPaths.ciAgentConfig`   | glob list                              | `.github/`, `.claude/`, `CLAUDE.md`, `AGENTS.md`, this file | CI and agent config. A run never builds a card that changes `.claude/`, `CLAUDE.md`, `AGENTS.md`, `.mcp.json` or this file: they steer the agents that review it. |
| `riskPaths.dependencies`    | glob list                              | manifests and lockfiles     | Dependency changes, for npm, pnpm, yarn, Python, Go, Rust and Ruby.                                                             |
| `models.budget`             | `large` \| `medium` \| `small`         | `medium`                    | The budget level. It picks the model and effort of every role you haven't set yourself.                                         |
| `models.roles.planner`      | `{ model, effort }`                    | sonnet, high                | Writes the plan and cards (`/plan`).                                                                                            |
| `models.roles.builder`      | `{ model, effort }`                    | sonnet, medium              | Builds one card.                                                                                                                |
| `models.roles.reviewer`     | `{ model, effort }`                    | opus, high                  | The fresh reviewer.                                                                                                             |
| `ci.policy`                 | string                                 | `cheap`                     | Section 3's CI table: nothing on drafts, one Ubuntu job on ready PRs, the full matrix on `staging`.                             |
| `branches.staging`          | boolean                                | `true`                      | Whether the repo uses a `staging` branch between `develop` and `main`.                                                          |
| `integration`               | branch name                            | `"develop"`                 | The integration branch: the only branch the runner merges reviewed `low` cards into locally and pushes. A trunk-based repo sets `"main"`; `main`, `master` and `staging` are never merged into locally, so there every card opens a PR you merge. `rachetari run` builds on it unless `--base` names another existing local branch (`main`, `staging`, `hotfix/x`); on any other base every card opens a PR and nothing is merged into or pushed to that base. A base that isn't a local branch is refused. |
| `deliver` | `"merge"` or `"pr"` | not written (runner default `"merge"`) | What a reviewed `low` card does: merge into `develop`, or open a PR like a `needs-you` card so nothing lands unseen (refit 4.15). |
| `review` | `"end"` or `"per-card"` | not written (runner default `"per-card"`) | When the judge runs. `"end"`: every runnable card is built and pre-checked first, then all are reviewed in one batch, then delivered; dependent cards follow in the next wave (refit 4.18). `"per-card"`: each card is built, reviewed and delivered without waiting for the others. |
| `agentPermissions.mode`     | permission mode                        | `acceptEdits`               | The runner's headless permission mode. A bypass mode (`bypassPermissions`, `dangerously-skip-permissions`) is a problem and is refused by the runner. |
| `agentPermissions.builder`, `agentPermissions.reviewer` | `{ allowedTools, disallowedTools }` (both optional lists) | not written | Extra tool rules per role, added to the built-in lists. `disallowedTools` is added to the runner's built-in denies and can never remove one. Not written by default; add by hand. |
| `commands`                  | object of argv lists                   | what `package.json` has     | The commands that check each card: any of `lint`, `typecheck`, `tests`, each an argv list such as `["npm", "run", "lint"]`. When the file names none of them, `/setup` finds them in `package.json` (`check-commands.mjs`); a key left out means the runner's built-in command (`pnpm lint`, `pnpm typecheck`, affected `vitest`), and a run is refused when that can't work in the repo. An explicitly empty list (`"lint": []`) means skipped on purpose: the check counts as passed, its tail reads "skipped (not configured)", and the run output and events list it as skipped. Set with `--command`. |
| `commands.setup`            | list of argv lists                     | not written                 | Steps run in order in the card worktree before lint, typecheck and tests, such as `[["docker", "compose", "up", "-d"], ["pnpm", "db:migrate:test"]]`. A failing step fails the checks with its output tail, and the other checks don't run. They run before every check pass (after the build, after a fix round, after the base is merged in), so each must be safe to repeat. The brief lists them, so the builder runs them too. Add by hand. |
| `commands.e2e`              | argv list                              | not written (not run)       | One end-to-end command (Playwright, Cypress) run after tests, and only when the other checks passed. Absent: not run, so existing repos are unaffected. `[]` means skipped on purpose. Add by hand. |
| `commands.screenshots`      | argv list                              | not written (off)           | Saves pictures of each finished card for the shell. The runner runs it once, in the card's worktree, when the card merges, opens a PR or stops for you. The command must write its `.png` files into the folder named by `RACHETARI_SHOTS_DIR` (`.rachetari/shots/<card>`), and nowhere else. It never fails or holds a card, and stops after 5 minutes. `[]` means off. Set with `--screenshots`; `/setup` asks. |
| `agentEnv.pass`             | list of variable names                 | not written                 | Variables passed from the runner's own environment to agents and to the check commands, such as `["DATABASE_URL_TEST"]`. By default every database, deploy, cloud and secret variable is dropped. Exact names only (letters, digits and `_`): no wildcards or patterns, and never `ANTHROPIC_API_KEY` and its kin. **Only test-scoped values belong here** (a test database, a sandbox key): every agent can read them. Agents still can't read `.env` files. Add by hand. |
| `budget.cardUsd`            | dollars above 0                        | not written                 | A card whose agents cost more than this in one run holds as `over-budget`, its work kept on its branch (refit 4.19). Add by hand. |
| `notify.url`                | an `https://` URL                      | not written                 | A private topic (for example an ntfy topic) that `rachetari run` POSTs each notice to: a card held or asking, the run ending. Desktop notifications need no setting (refit 4.20). Add by hand. |
| `userOwned`                 | list of key paths                      | not written until an option is used | Keys set by the options below. A re-run keeps them even when they equal a kit default. |
| `notes`                     | list of text                           | not written                 | Free notes added with `--note`. The kit never reads them.                                                                      |
| `riskPaths.custom`          | glob list                              | not written                 | Your own risk paths, added with `--add-risk-path`. Counts as a risk path like the others.                                      |

A diff of 50 lines or fewer gets a lighter reviewer (`sonnet`, medium) while `reviewer` is
the kit's default (`opus`, high). To keep the default for small diffs too, add
`"models.roles.reviewer"` to `userOwned`.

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

## Editing without hand-editing: options

Run the script with any of these to change the file. Each change goes in `userOwned`, so
re-runs keep it. A bad value (a `--budget` name or number that isn't valid) writes
nothing (exit code 2).

- `--add-risk-path <glob>`: repeatable. Adds the glob to `riskPaths.custom` (once).
- `--budget lines=400,cards=3,minutes=45`: sets `reviewBudget.linesPerRun`,
  `cardsPerRun` and `minutesPerDay`; give any of the three. Whole numbers above 0.
- `--note <text>`: repeatable. Adds a line to `notes` (once).
- `--command tests="uv run pytest"`: repeatable. Sets the `lint`, `typecheck` or `tests`
  command, split at spaces. `off` skips that check on purpose.
- `--screenshots "npm run shots"`: sets `commands.screenshots`, split at spaces. `off` turns it
  off.

For example: `node rachetari-json.mjs --add-risk-path "src/billing/**" --budget lines=400`.
Keys the options don't cover (`agentPermissions`, `commands.setup`, `commands.e2e`, roles) are edited by hand;
the script keeps whatever you put there and checks it.

## Re-runs replace only the defaults they recognise

Every default the kit has ever written is kept in `rachetari-defaults.mjs`, one
generation per kit version. On a re-run, for each key the kit knows:

- **Missing:** added with today's default.
- **Equal to a default from any generation:** replaced with today's default. A role
  counts as one value (model and effort together), and its default follows
  `models.budget`: set the budget to `large` and every role you haven't changed moves
  to `large`'s.
- **Listed in `userOwned`:** yours, and kept, whatever its value.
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

### `commands` and skipping a check

```json
"commands": { "lint": [], "tests": ["npm", "test"] }
```

- A key you leave out keeps the runner's built-in command (`pnpm lint`, `pnpm typecheck`, affected `vitest`).
- `"lint": []` skips that check on purpose (for a repo with no lint script yet). It is reported as "skipped (not configured)", never silent. Only an empty list skips; a command that cannot be run still fails.
- Write `npm`, `npx`, `pnpm` or `yarn` plainly: on Windows the runner starts their `.cmd` itself. Arguments containing `& | < > ^ " % !` or a backtick are refused for those.
- The builder and reviewer may run exactly these commands, whatever tool they use. For more (another npm script, say), add `agentPermissions.builder.allowedTools`, such as `["Bash(npm run:*)"]`; it extends the built-in list. Install commands (`npm ci`, `npm install`, `pnpm install`, …) are always denied, because card worktrees link the main checkout's `node_modules`.
