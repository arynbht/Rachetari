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
| `packages/cli`     | The `rachetari` command: `run`, `check-card`, `review --pr`, `release`                                                           |
| `packages/runtime` | The judge behind `review --pr`                                                                                                   |
| `packages/engine`  | The AI client and detectors the judge and runner use                                                                             |
| `apps/desktop`     | The Electron shell: cards, questions and answers for the repos you add                                                           |
| `skills/`          | Area skills (UI, testing, docs, …) with `skills/INDEX.md`                                                                        |
| `cards/done/`      | Finished cards                                                                                                                   |
| `docs/`            | `refit-plan.md` (the plan), `glossary.md`, `open-questions.md`, and `archive/` for finished logs                                 |

## Install on a machine

Once per machine, and again after pulling a change to `kit/`:

```sh
pnpm kit:install
```

It copies `/setup` and the commands (`/card`, `/park`, `/done`, `/handoff`, `/pickup`,
`/no-comments`, `/plan`) into `~/.claude/skills/` and stamps each copy, so
`pnpm kit:install --check` can tell whether a machine is current. Copy `skills/` to
`~/.claude/kit-skills/` too if you want the library `/setup` offers from.

Then, in any repo, run `/setup`. Without overwriting anything, it writes a minimal kit:
the `CLAUDE.md` section, the card template and backlog, the commands, the runner's role
files, `rachetari.json` and the ignore lines. It asks whether cards integrate into
`develop` (then `staging` and `main`) or straight into `main` (trunk), then offers the
rest in one question: the checklist and stage, `develop`/`staging` branches and rulesets,
CI and CD templates, the machine baseline, `DESIGN.md` and `CONSTRAINTS.md` drafts, the
floorplan map, the skills library, and the `days/` and `nights/` folders. After that, `/card <request>`
starts a card, `/plan` turns a spec into approved cards, and `rachetari run` builds them.

## Working on this repo

`pnpm check` runs everything CI does: typecheck (packages, their tests and the desktop),
lint, format, boundaries and the test suite with the coverage floor. For one change, run
one test file: `pnpm exec vitest run <path>`. How a session works here is in `CLAUDE.md`.
