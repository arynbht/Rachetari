# Glossary

One line per word this repo's plans, reviews and agents use. When a discussion needs a
word that isn't here, add it. When two words name one thing, pick one and note the other.
(Taken from pstack's `CONTEXT.md`; see `docs/pstack-lessons.md`.)

## Work

- **Card**: one unit of work, written in `CARD.md` (or `cards/T-NNNN.md`) with a goal,
  criteria that each have a check, files in scope, and a gate. One card is one branch
  `card/<id>` and one PR.
- **Criterion**: one line a card must meet, with the command that checks it.
- **Files in scope**: the only files a card may edit. Anything else is a stop-and-ask.
- **Gate**: a card's risk tier, `low` or `needs-you`. `needs-you` always ends in a PR for
  the owner; a file in a risk path makes a card `needs-you`.
- **Risk paths**: globs in `rachetari.json` (auth, dependencies, migrations and so on)
  whose files need the owner.
- **Parked line**: one line noting something outside the card, under "Parked" in the
  card. The merger appends it to `BACKLOG.md`. Never fixed by the card that saw it.
- **Stop and ask**: the list of changes a session never makes alone (CLAUDE.md rule 4).
- **Evidence**: the command and its output, pasted under a card's "Evidence". Anything
  not run is `UNTESTED`.
- **Day doc**: `days/<date>.md`, what the owner wants from a day. `/plan` turns it into a
  **plan page** of sized cards for one approval.
- **Resume point**: where the next session starts. A card's "Next step" with a card;
  `NOW.md` without one.

## Running cards

- **Runner**: `rachetari run`, which builds approved cards with `claude -p` agents and no
  one watching (`packages/runner`).
- **Run**: one `rachetari run`. Its state is `.rachetari/run.json`, never committed.
- **Builder**: the agent that writes a card's code (`.claude/agents/rachetari-builder.md`
  for the runner; this repo's manual line has its own `builder.md`).
- **Reviewer** (also called **the judge**): a fresh agent that reviews one commit of a
  card and answers with a JSON verdict bound to that commit.
- **Checks**: lint, typecheck, affected tests and the scope check the runner runs after
  the builder.
- **Fix round**: one more builder pass after a failed check or a blocking review. There
  is one of each; after that the card is held.
- **Hold**: a card stopped for the owner, with a class: `infra`, `check`, `review`,
  `scope`, `question` or `blocked`. Its question goes in `questions.md`.
- **Pre-checked**: a card that is built and passed its checks, waiting for the judge.
- **Wave**: with the judge at the end (the default), the runner builds and pre-checks
  every card it can, then judges them all, then repeats for cards that waited on a parent.
- **Deliver**: what happens to an approved card: `merge` (`--no-ff` into the base, for
  `low` cards) or `pr`.
- **Lane**: one card in build at a time. Lanes run side by side, at most 3, fewer when
  free memory is low. **Width** is the number of lanes.
- **Slots**: how many agents this machine can run at once, from `~/.rachetari/machine.json`.
- **Review budget**: the lines and cards the owner will review per run, from
  `rachetari.json`.

## Branches

- **Integration branch**: `develop` (or its like) when a repo has one, else the default
  branch. Cards branch from it and PR into it. Sessions never push to it.
- **Worktree**: a card's own checkout at `<repo>.wt/<card-id>`, a sibling of the repo.
- **Held tag**: `rachetari/held/<card>/<run>`, keeping a held card's leftover branch
  before the next run discards it.

## The repo and the kit

- **Kit**: `kit/`, what `/setup` installs into a project: commands, templates, role
  files, `rachetari.json`, CI templates.
- **Commands**: `/card`, `/park`, `/done`, `/handoff`, `/pickup`, `/no-comments`, `/plan`.
  This repo runs byte-for-byte copies of the kit's (`kit/repo-sync.test.ts`).
- **Area skills**: plain folders under `skills/` a card names under "Skills"; at most
  three are read per card.
- **Refit**: the rebuild of this repo into the kit and runner, planned in
  `docs/refit-plan.md` as numbered **work packages** (4.18 and the like).
- **Manual line**: before the runner, the owner's main session (the **foreman**)
  starting builder agents in parallel, one PR per card. Frozen; its agents are in
  `docs/archive/agents/`.
- **Shell**: the Electron desktop app in `apps/desktop`.
- **floorplan**: the code map a session queries before searching (`node floorplan/query.mjs`).

## History

- **Rivetari**: this repo's former name, parked at `32f4b88`. Renamed everywhere on
  2026-12-21 (D-22). The code still reads its old marker, `.rivetari/` state and
  `RIVETARI_CALL_TIMEOUT_MINUTES`, and never writes them.
- **WorkStep**, **BreathBand**: the pilot projects the runner and the manual line were
  tried on (`docs/workstep-trial-findings.md`, `docs/pilots-postmortem.md`).
- **Dinner test**: the acceptance test for the runner. Start a day's cards, leave for 90
  minutes, come back to a PR per independent card and one list of questions.
- **Army mode**: the earlier name for running several cards at once (`docs/archive/army-mode.md`);
  now lanes.
