# Rachetari

The direction layer: a plain Claude Code session that works one card at a time, with the
repo's own files holding what's planned, done, left and not yet accounted for, and a
runner that builds approved cards unattended. It is built from the working parts of
Rivetari, which is parked at `32f4b88`. `SCOPE.md` is the spec; if something isn't in it,
it isn't being built.

What's here:

| Path               | What it is                                                                                                                       |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `kit/`             | `/setup` and the templates it installs: the card, the backlog, the `CLAUDE.md` section, the runner's role files and the commands |
| `packages/card`    | Card format v2: the parser and validator                                                                                         |
| `packages/runner`  | The runner: preflight, build, checks, review, then a local merge or a PR                                                         |
| `packages/cli`     | The `rachetari` command: `run`, `check-card`, `review --pr`, `release`, `stranger`                                               |
| `packages/runtime` | The judge behind `review --pr`                                                                                                   |
| `packages/engine`  | The AI client and detectors the judge and runner use                                                                             |
| `apps/desktop`     | The Electron shell: cards, questions and answers for the repos you add                                                           |
| `skills/`          | Area skills (UI, testing, docs, …) with `skills/INDEX.md`                                                                        |
| `cards/done/`      | Finished cards                                                                                                                   |
| `docs/`            | `refit-plan.md` (the plan), `glossary.md`, `open-questions.md`, and `archive/` for finished logs                                 |

## Start here

`docs/start-here.md` is the short way from nothing to a finished run on your own project.

## Install on a machine

Once per machine:

```sh
node install.mjs            # the rachetari command and /setup
node install.mjs --shell    # the same, and the desktop app
node install.mjs --update   # fast-forward this checkout, then the same steps
```

It needs Node 22, git and pnpm (or corepack), and warns when `claude` or `gh` is missing.
It is safe to run again. `--update` refuses a checkout with local changes, or one that
can't fast-forward, and changes nothing. Once the desktop app was built here, later runs
keep it up to date without `--shell`.

What it does: installs the packages, builds, links the `rachetari` command to this
checkout with `npm install -g ./packages/cli` (so a later `pnpm build` updates it too), and
runs `pnpm kit:install`. That last one copies `/setup` and the commands (`/card`, `/park`,
`/done`, `/handoff`, `/pickup`, `/no-comments`, `/plan`) into `~/.claude/skills/` and
stamps each copy, so `pnpm kit:install --check` can tell whether a machine is current.
It also copies `skills/` to `~/.claude/kit-skills/`, the library `/setup` offers from and
`/plan` picks each card's skills from. A folder of your own there is left alone,
and the installer says what it lacks and how to swap it.

`pnpm --filter @arynbht/rachetari-desktop preview` opens the desktop app. To work on
Rachetari itself, run a plain `pnpm install`: the checks cover the desktop app too.

Then, in any repo, run `/setup`. Without overwriting anything, it writes a minimal kit:
the `CLAUDE.md` section, the card template and backlog, the commands, the runner's role
files, `rachetari.json` and the ignore lines. It asks whether cards integrate into
`develop` (then `staging` and `main`) or straight into `main` (trunk), then offers the
rest in one question: the checklist and stage, `develop`/`staging` branches and rulesets,
CI and CD templates, the machine baseline, `DESIGN.md` and `CONSTRAINTS.md` drafts, the
floorplan map, the skills library, and the `days/` and `nights/` folders. After that, `/card <request>`
starts a card, `/plan` turns a spec into approved cards, and `rachetari run` builds them.

### Status and notifications

`rachetari clean` lists the branches and worktrees merged work left behind and why anything
else stays; `--go` deletes them. `rachetari status [--watch]` prints one line per card of the current or last run: where it
is, its PR or merge, its cost and its last event. Runs record events in
`.rachetari/events.ndjson`, and one metrics line per delivered card in
`.rachetari/metrics/cards.ndjson`. Both stay on this machine. `rachetari run` shows a
desktop notification when a card holds or asks, and when the run ends: a toast on
Windows, `osascript` on macOS, `notify-send` on Linux. Set `notify.url` in
`rachetari.json` to push the same notices to your phone. For interactive sessions, add a
Claude Code `Notification` hook that runs `rachetari notify`. It reads the hook's message
on stdin.

### Three cards at once

A run works on up to three approved cards at the same time: cards that don't depend on each
other and whose "Files in scope" can't overlap. The others wait their turn, and merges go
one after another. It takes fewer while the machine is short of CPU or RAM, or when
`machine.json` allows fewer slots. `rachetari run --lanes 1` goes one card at a time; a
resumed run keeps its number unless you pass `--lanes` again. Every lane checks its own
worktree on the same machine, so use `--lanes 1` when the project's checks share one
database or a fixed port.

### Answering a question

A builder that needs a decision stops, and its card is held as `builder-question`. Write
your answer after `Answer:` in `.rachetari/questions.md`, then run `rachetari run
--resume`: it shows which cards carry on and which still wait, and `--go` starts them. The
card, fast-lane cards included, continues on its own branch and worktree, and the cards
that waited on it run after it. Answers to other kinds of hold are not read. Do this before
starting another run in the repo, which replaces the saved one.

### The fast lane

`rachetari fast "fix the typo in the footer" [--files a,b] [--go]` runs one small change
through the runner with a card it writes itself. Past 50 lines or 2 files it becomes a PR
for you instead of merging.

### Before launch: the stranger

`rachetari stranger` tries on your own running app what someone from outside would: open
another person's data, fake a payment, read what was left open, try many passwords,
and use every page by keyboard only. `docs/start-here.md` says how. It exits 0 when nothing
got in, 1 when something did and 2 when it could not run.

## Working on this repo

`pnpm check` runs everything CI does: typecheck (packages, their tests and the desktop),
lint, format, boundaries and the test suite with the coverage floor. For one change, run
one test file: `pnpm exec vitest run <path>`. How a session works here is in `CLAUDE.md`.
