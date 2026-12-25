# Independent evaluation: efficiency, weight, and fit for a full-stack developer

An agent with no access to the earlier review (`docs/review-2026-12-21.md`) read the repo
on 2026-12-21 and answered one question: is Rachetari worth its weight for a solo
full-stack developer (frontend, API, database, ships often, uses Claude Code daily)? It
read files only and ran nothing. Three of its claims were then checked against the code
(the `*auth*` glob, the develop-only base, the root-only `node_modules` link); all three
hold. The rest is as it reported.

## Verdict

Not as it is. It is a careful, safety-first process tuned to one owner's multi-machine
setup, its core loop has not completed a real run, and nothing measures a payoff
(`metrics/cards.ndjson` has 0 lines; refit lines have `mine` and `cost_usd` null). For
everyday full-stack work it adds ceremony around what that developer does most
(migrations, tests, small fixes) and can't run what they test with (a database, a dev
server, e2e).

## 1. Efficiency

- **A one-line fix by hand:** `/card` (questions, a branch, two pushes), set `ready`,
  pick up (a push), edit, `/done` (deslop, criteria, checks, draft PR, card moved), mark
  ready, merge. About 6 commands, 3-4 pushes, 2 files of bookkeeping, against "fix X" in a
  plain session. The fast lane (`SCOPE.md`, "The fast lane") would fix this; it isn't built.
- **A UI + API + migration feature:** the 5-file, ~300-line card cap
  (`plan/SKILL.md`, `card/SKILL.md`) splits it into 2-4 dependent cards; migrations are a
  risk path and a stop-and-ask; changing an existing test is a stop-and-ask too. Expect
  hours of wall time and several attention points.
- **Costs:** every runner card gets a fresh builder and a fresh high-effort reviewer
  whatever its size (`pipeline/agent.ts:20-23`), up to two fix rounds, and checks up to
  three times (`run-card.ts`).
- **Saves:** unattended batches of small low-risk cards, a review bound to the commit,
  worktree isolation, crash resume. Unproven until a real run is measured.

## 2. Weight

- `node_modules` 519 MB, 804 packages: Electron, electron-builder and Playwright sit in
  the one workspace. The CLI is private, so there is no install path for `rachetari`.
- Two AI paths: the runner uses `claude -p`, the judge the SDK or the CLI.
- About 21k source lines: desktop 10.7k, runner 4.8k, runtime 2.5k, cli 1.3k, engine
  1.1k, card 0.7k.
- `/setup` (a 215-line prompt) writes about 20 things, including a 15-section checklist,
  two extra branches with rulesets, CI and CD, a machine baseline.
- About 35 glossary terms, and two card stores (`CARD.md` on a card branch for manual
  work, `cards/<id>.md` on develop for the runner). Concepts are the weight, not tokens:
  the per-session docs are about 8 KB.
- Could go with no loss to this user: the legal and motion skills, checklist stages,
  nights/ and days/ as defaults, machine.json as a default, `/done`'s deslop pass, the
  required develop/staging split.

## 3. Fit

- **Database and migrations:** the agent environment drops every database and secret
  variable (`preflight/agent-env.ts`), with no setting to pass a test database URL.
  Integration tests that need a database can't pass in the runner.
- **Dev server, e2e, services:** no compose, migrate or Playwright step in the checks.
- **Workspaces:** only the root `node_modules` is linked into a card worktree
  (`pipeline/link-deps.ts`); per-package folders in a pnpm workspace would be missing.
  Not run, read only.
- **Hotfixes:** `SCOPE.md` names `hotfix/`, but `rachetari run` refuses any base but
  `develop` (`commands/run.ts:272`).
- **Risk paths too wide:** `**/*auth*` matches `author` and `oauth`; any `package.json`
  edit makes a card needs-you (`kit/setup/rachetari-defaults.mjs:37,54`).
- **Teammates:** `held_by` is a hostname; the model is one person on several machines.
- Would make them drop it: the first migration feature becoming four PRs and a stop, and
  the runner unable to reach the test database.

## 4. The five changes, by value for weight

1. **Fast lane, M.** One request, checks, a review sized to the diff (a cheaper model
   below N lines), a PR. `run-card.ts`, `agent.ts`, `cli.ts`, `CLAUDE-section.md` rule 1.
2. **Run a real full-stack repo, L.** A `setup`/`services` step (compose up, migrate the
   test database), a test-only env allowlist, an optional e2e check, per-package
   dependencies in worktrees, a configurable base (allow `main` for hotfixes); then one
   real run with metrics. `agent-env.ts`, `checks.ts`, `link-deps.ts`, `run.ts`,
   `rachetari-json.mjs`.
3. **Retune the rules, S.** A migration ends as a PR for the owner instead of a stop;
   test edits the behaviour needs are allowed and named in the commit; vertical-slice cards
   of about 10 files; narrow `*auth*`. `CLAUDE-section.md`, `rachetari-defaults.mjs`,
   `plan/SKILL.md`, `card/SKILL.md`.
4. **Minimal `/setup` by default, M.** The CLAUDE section, card template, commands and
   `rachetari.json`; everything else opt-in, and trunk-based allowed. `kit/setup/SKILL.md`
   (215 lines to about 60), `branches.mjs`, `baseline.mjs`, `sections.md`.
5. **Packaging and one model, M.** Electron and Playwright out of the root install, a
   published or bundled `rachetari`, one card store, the judge on `claude -p`.
