# What enforces each rule

A rule nothing enforces is a wish. When an agent repeats a mistake, fix it at the highest
level that works: architecture, then a type, then a lint or hook whose message names the
fix, then a test. Write prose last, and only for judgment calls. When a correction
repeats a rule this table marks "nothing", that is the signal to enforce it. Drop a rule
once its mistake can't happen. (Taken from pstack's `correct` and
`principle-encode-lessons-in-structure`; see `docs/pstack-lessons.md`.)

| Rule | Enforced by |
| --- | --- |
| Never merge, never mark a PR ready (CLAUDE.md 7) | `settings.json` deny rules and `hooks/guard-commands.mjs` |
| Never push to `main` or `staging` (CLAUDE.md 7) | `hooks/guard-commands.mjs` |
| Never push to the integration branch from a card (CLAUDE.md 7) | no allow rule, so a session's push to `develop` asks the owner first; the runner merges low cards itself |
| Edit only the card's "Files in scope" (CLAUDE.md 2) | the runner's scope check holds the card (`runner/src/pipeline/checks.ts`); `/done` lists files out of scope |
| Stop and ask list (CLAUDE.md 4) | the runner's diff detectors (dependencies, deleted or skipped tests, lint and CI config, risk paths) hold the card; a risky file the card names is delivered as a PR naming it, except what steers the agents (`pipeline/diff.ts`, `preflight/steers.ts`); nothing in a manual session |
| Done means shown (CLAUDE.md 5) | `/done` runs each criterion's check; the runner's reviewer needs `file:line` plus evidence for a blocking finding |
| Leave a resume point (CLAUDE.md 6) | `/handoff`; nothing checks that it ran |
| Agents never install packages | `runner/src/pipeline/permissions.ts` `INSTALL_COMMANDS`, always denied |
| No recursive `grep`, no huge regex repeats (`search.md`) | `hooks/guard-commands.mjs` |
| One test run at a time (`test-runs.md`) | `hooks/guard-commands.mjs` refuses a vitest start while one runs |
| Free-memory limits (`memory-limits.md`) | the runner's preflight free-RAM check for runs (`checkSlots`); nothing for sessions |
| The repo's commands and CLAUDE.md match the kit | `kit/repo-sync.test.ts` |
| No `.rachetari/` state in git | `.gitignore` (written by `/setup`, `worktrees.mjs`) |
| Owner rulings are quoted word for word | nothing; `/handoff` asks for it |
