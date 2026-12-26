---
name: setup
description: Install the direction kit into this repo. By default a minimal kit (the CLAUDE.md section, the card template, the commands, the runner's role files, rachetari.json, the ignore lines) and the safety floor (the checklist and the CI scans); branches, CD and the rest are opt-ins offered in one question. Use when the user types /setup, in a new or existing repo. Safe to re-run.
disable-model-invocation: true
---

Set this repo up, or refresh it. You never edit product code in this step. Steps 1 to 5
are the default install, "The safety floor" included; an opt-in below runs only when I pick
it in step 3.

Notes from me: $ARGUMENTS

## 1. Look before writing

- Find the stack from manifests and lockfiles, and the test, lint, typecheck and build
  commands from the repo's own scripts and CI. Run each and record the result; a missing
  one is recorded as missing, not guessed.
- Note what exists: `CLAUDE.md`, `AGENTS.md`, `BACKLOG.md`, `CARD.md`, `CHECKLIST.md`,
  `DESIGN.md`, `CONSTRAINTS.md`, `rachetari.json`, `.claude/`, CI workflows, a spec or
  roadmap. When my notes say `--update`, do "Re-runs and `--update`" first.

## 2. Write the kit, overwriting nothing

- Work on the current branch, unless it's the default branch: then create
  `chore/kit-setup` from it. Step 5 commits everything there.
- Every file, opt-ins included: missing is written, identical is left, different is kept
  with the kit's version beside it as `<name>.kit.<ext>` (`comment-report.kit.mjs`). For
  `CLAUDE.md`, propose the section as a diff and wait for my yes.
- Copy from `${CLAUDE_SKILL_DIR}/templates/` (the `templates/...` paths below), never from
  memory, in the repo's line endings as `${CLAUDE_SKILL_DIR}/eol.mjs` finds them.
- The "How work is done here" section of `CLAUDE.md`, from `templates/CLAUDE-section.md`
  exactly. If `CLAUDE.md` has a "start every task with /rivetari" line, tell me.
- `cards/TEMPLATE.md` (from `templates/CARD.md`), `cards/done/`, `BACKLOG.md`, and
  `BACKLOG.md merge=union` in `.gitattributes`, so the lines the merger appends from each
  card's "Parked" merge without conflict. No example lines in either file.
- The commands `card`, `park`, `done`, `handoff`, `pickup`, `no-comments` and `plan`, each
  folder whole from `templates/skills/<name>/` to `.claude/skills/<name>/`. Skip one when
  `~/.claude/skills/<name>/` is current (`node <kit>/install.mjs --check`) or `.gitignore`
  ignores `.claude/skills/` (or `.claude/`); in the second case with no current user-level
  copy, tell me to run `pnpm kit:install`.
- `.editorconfig`, only when the repo has none. Describe the format the files already
  have, from the formatter's config (such as `.prettierrc`) or else the source files:
  indent style and size, final newline, trailing whitespace, and the line endings
  `eol.mjs` finds. Leave out any setting the files disagree on, and reformat nothing.
- The runner's role files, `templates/agents/<role>.md` to
  `.claude/agents/rachetari-<role>.md`, for `builder` and `reviewer`.
- From the repo root run `node ${CLAUDE_SKILL_DIR}/rachetari-json.mjs`. Don't edit
  `rachetari.json` yourself but for the branch flow below; its options are in
  `${CLAUDE_SKILL_DIR}/rachetari-json.md`. Exit 1 lists problems; 2 wrote nothing: say why.
  Its `check` lines are what the runner will run on every card. Where one differs from what
  you ran in step 1, or nothing was found (another stack), run it again with
  `--command lint="<command>"`, `typecheck=` or `tests=`; `off` for a check the repo
  doesn't have. The run stops every card that fails them, so they must pass now: list any
  that doesn't at the top of your report.
- Branch flow: ask me "develop flow" (cards integrate into `develop`, then `staging` and
  `main`) or "trunk" (cards integrate into `main`, each as a PR I merge: the runner never
  merges into `main` itself). Skip the question when `rachetari.json`
  has `integration`; with nobody to answer, take the develop flow.
  - Trunk: add `"integration": "main"` to `rachetari.json` and set `branches.staging` to
    `false` (re-runs keep both). Create no `develop` or `staging`.
  - Develop flow: leave `integration` out (the runner defaults to `develop`). When
    `develop` is missing, mark the branches opt-in as needed in step 3.
- Run `node ${CLAUDE_SKILL_DIR}/worktrees.mjs --dry-run`, then without `--dry-run`: it adds
  `.rachetari/` to `.gitignore` and `.claude/worktrees/` to `.prettierignore`
  (`${CLAUDE_SKILL_DIR}/worktrees.md`). Keep its `checklist (hygiene):` line; 2: say why.

## 3. Offer the opt-ins

Ask me once, listing each with what it writes; I pick any, all or none. With nobody to
answer, pick none. On a re-run, refresh the ones whose files are there without asking.

Branches and rulesets (develop flow) · CD template · Machine baseline · Fit files (`DESIGN.md`, `CONSTRAINTS.md`) · Floorplan map · Skills
library (with `quality/deslop`, which `/done --sweep` runs) · Day and night folders ·
Screenshots of each finished card (only when the repo has UI; say that it adds a minute or
more to every card).

Run the picked ones in the order of the "Opt-ins" section. Then run "The safety floor",
which every repo gets: don't ask about it. If my notes say to leave it out, do, and say in
the report that nothing scans this repo.

For the checklist, first run `node ${CLAUDE_SKILL_DIR}/website.mjs --dry-run`. When it finds
a website, or step 1 found one it can't see (such as a Rails or Django site), ask in the
same question: "Can people open some of these pages without signing in, and should search
engines find them?" Say what it found. Skip it when `CHECKLIST.md` already has a `web.` line.

## 4. Seed the backlog

Add the unbuilt items of a spec or roadmap you found, and the failing `CHECKLIST.md` lines
if there is one, to "Next up" in `BACKLOG.md`, in the order you'd do them, one line each.
Do not draft cards.

## 5. Commit, report and stop

Commit everything as one commit, `chore(kit): set up the direction kit`. Never push.

Tell me: the branch and commit; the stack and commands found; files written and files
placed beside existing ones; commands skipped and why; repo role files that differ from
the kit's (`rachetari run` reads those); what each script printed; whether
`rachetari check-card`, which `/plan` runs, is on the path; the branch flow; the opt-ins
picked and not picked; the first three items in "Next up". Then stop. I decide what
becomes a card.

## The safety floor

Always, after the opt-ins, because the checklist reads what they printed: "CI template",
then "Checklist and stage". Its third part needs nothing here: `rachetari run` gives its
reviewer a fixed list of problems that always block a merge.

Tell the owner about the last part, for the day the project goes live: run
`rachetari stranger --init`, fill in `stranger.json` (it holds names of variables, never
secrets), then `rachetari stranger`. It tries what a stranger would: another person's data,
a fake payment, the site by keyboard only. Nothing in its report may say "broke in".

### CI template

Run `node ${CLAUDE_SKILL_DIR}/ci-template.mjs --dry-run` from the repo root, then without
`--dry-run`. It writes `.github/workflows/ci.yml`, or `ci.kit.yml` beside a workflow that
exists, and never over one (`${CLAUDE_SKILL_DIR}/ci-template.md`). With it
comes `.github/semgrep.yml`, the code scan's rules. Report the expected monthly minutes it
prints. Exit code 1 means no known stack, so no template: say so. When
it wrote `ci.kit.yml`, add this line under `cicd`:
``- [ ] merge ci.kit.yml into the repo's own CI, so one `ci` job is the required check (cicd) · check: .github/workflows has no ci.kit.yml``.

Then run the package scan's command from the workflow once, here. If it finds holes, list
them at the top of your report and add each as a line to "Next up": the first PR will fail
on them. Change no package yourself.

### Checklist and stage

Run this one last: it reads the lines the other scripts printed.

The checklist is `CHECKLIST.md`, one line per thing that must stay true, in fifteen
sections that are always there. If it's missing, write it from `templates/CHECKLIST.md`,
which also shows the line format. Then fill it:

- **Lines.** Read `templates/sections.md`. From each section, keep the controls that
  apply to this repo's stack and type, judged from their titles and what step 1 found: a
  control about UI, a database, a deployed service or a public site applies only when the
  repo has one. Write each as a line that leads with its id in backticks, then its title.
  Add the starter lines under their sections, without an id: it builds (development);
  tests exist and pass (testing); lint and typecheck are clean (quality); CI runs them on
  PRs (cicd); no secrets in the repo (security); dependencies are locked (hygiene); the
  README says how to run it (documentation). Five more starter lines keep slop out, each
  with the check it names:
  - lint fails on unused code (quality): the linter's resolved config, such as
    `eslint --print-config` on a source file, has its unused-vars rule at `error`.
  - complexity and file-length limits are set (quality): the resolved config has
    `complexity` and `max-lines` at `error`, or the stack's equivalent.
  - typecheck is strict (development): for TypeScript this is the catalog's
    `dev.typecheck.strict` line, so keep that one and don't write a second.
  - a dead-code check runs (quality): for JS and TS, knip is in a `package.json` script
    and in CI, and you run it.
  - `/done` runs the comment report (quality): `.claude/skills/done/SKILL.md` calls
    `comment-report.mjs`, and the script is beside it.
- **Script lines.** Add the worktrees script's `checklist (hygiene):` line from step 2
  under `hygiene` as it printed it. Under `hygiene`, the `repo.branch-protection` line is
  the branches script's `checklist (hygiene):` line, as it printed it, in place of the
  catalog's title and check; with trunk, or when branches weren't picked, it is
  `[ ] unchecked:` saying so. On a re-run, replace those lines' text with the new one,
  keeping my stage tag.
- **Website lines.** From the repo root run `node ${CLAUDE_SKILL_DIR}/website.mjs`. It adds
  the search-engine and AI-search lines to a repo with a website and nothing to any other.
  When I said the pages aren't public, run it with `--private` instead; when it's a site the
  script can't see, with `--public`. With nobody to answer, run it plain, and say in the
  report that `--private` takes the lines out again. Its lines start unchecked: run the
  checks you can, and drop one that can't apply with `- n/a:` and its id.
- **Stages.** Tag each catalog line `· stage:` from the phase-to-stage table at the top of
  `sections.md`, and each starter line `foundation`. The tag is mine to change after that.
- **Checks.** Every line names its check after `· check:`. The rule, with no middle:
  - **Checked by a command:** the check is a command you can run now, and what it
    verifies is wired into CI or the repo's own scripts. Run it and mark the line pass
    `[x]` or fail `[ ]`.
  - **Unchecked:** no command can decide it (most `manual` and `reviewed` controls). Mark it
    `[ ] unchecked:` with what a person should look at as its check. Never mark it passed.
  - **A tool that exists but is not wired into CI is a fail, not a pass and not
    unchecked.** Example: knip is installed and passes when you run it, but no CI step or
    script runs it: the line is `[ ]` (fail), and its text says "not run in CI".
- **n/a.** A section where nothing applies keeps its heading and gets one `- n/a:` line
  saying why.
- **Re-runs.** Keep my lines and my edits, stage tags included, and only update results.
  Add new lines at the bottom of their section, marked `new`. Never add a catalog id
  that's already in the file, on any line, `n/a` ones included.
- **An old checklist.** If `BACKLOG.md` still has a "Repo checklist" section, move its
  lines into `CHECKLIST.md` as they are, each under the closest section, adding
  `· stage:` before its check, from the group it sat in. Then replace that section, heading
  included, with the one line `The checklist is in [CHECKLIST.md](CHECKLIST.md).`
- **Proposals.** A `[checklist]` line parked in a card arrives in `BACKLOG.md` via the
  merger, from the card's "Parked", and stays there as a proposal for me. Don't move it
  into `CHECKLIST.md`.

Print a table of the pass, fail, unchecked and n/a counts for each section.

Then state the stage: the lowest stage with a failing line, read from the lines' stage
tags. Write it on the `Stage:` line at the top of `CHECKLIST.md`, as
`Stage: <name> — decided by <the lines that decide it>`, and fill in the line below it,
``Last `/setup`:``, with today's date and the branch. Report the stage and why, and the
count of passing, failing and unchecked lines.

## Opt-ins

### Branches and rulesets

Develop flow only. Run `node ${CLAUDE_SKILL_DIR}/branches.mjs --dry-run` from the repo root
and show me what it would create on origin and GitHub. Run it without `--dry-run` only on
my yes. In a non-interactive run (nobody to answer, such as `claude -p`) it stays a dry
run: keep the dry run's output, say that nothing was created, and tell me to apply it with
`node ${CLAUDE_SKILL_DIR}/branches.mjs` from the repo root. It creates missing `develop`
and `staging` branches and applies the rulesets where GitHub enforces them, and never
changes one that's there (`${CLAUDE_SKILL_DIR}/branches.md`). The `PR and green ci`
ruleset needs a check named `ci`, which the CI template adds. Keep its
`checklist (hygiene):` line for the checklist. Exit code 1 means a gap that line names; 2
means it stopped: say why.

### CD template

Run `node ${CLAUDE_SKILL_DIR}/cd-template.mjs --dry-run`, then without `--dry-run`. It
writes a workflow only when the repo deploys (`cd.yml`, or `cd.kit.yml` beside the repo's
own; never over one; `${CLAUDE_SKILL_DIR}/cd-template.md`). It deploys `staging` and
version tags, so with trunk, say that its staging job won't run. When it wrote one and the
checklist was picked, add this line under `cicd`:
``- [ ] create the staging and production environments, with required reviewers on production and deploy secrets on the environments only (cicd) · check: gh api repos/<owner>/<repo>/environments``.

### Machine baseline

Run `node ${CLAUDE_SKILL_DIR}/baseline.mjs --if-missing`. It measures this machine into
`~/.rachetari/machine.json` only when that file is missing (`${CLAUDE_SKILL_DIR}/machine.md`);
report what it printed, and say in the report that this writes `~/.rachetari/machine.json`,
a file outside the repo in my home folder that is never committed (`baseline.mjs --help`
lists its options).

### Floorplan map

Run the floorplan skill (the `floorplan` plugin's `/floorplan`). It writes only
`floorplan/`, which `.gitignore` already covers. If the plugin isn't installed, say so and
carry on without it. Which mode depends on the repo:

- Existing repo (it has product code): ask floorplan to build the map, so later sessions
  can look things up before searching the code.
- New repo with no code: if there's a product document (a PRD, a spec, `docs/prd.md`), ask
  floorplan for a blueprint, which drafts `floorplan/plan.json` from it, so `/plan` starts
  from a shared picture of the parts. With no document, skip it and say so.

Never write `plan.json` or the map yourself.

### Skills library

Cards don't need this: `/plan` names the skills each card needs and copies those in. This is
for skills I want in every session here. Show me `~/.claude/kit-skills/INDEX.md` and ask
which. Copy those into the repo's `skills/`, and always copy `quality/deslop` into `skills/quality/deslop/`
as well, whatever areas I pick, because `/done --sweep` runs it. List everything copied in
`skills/INDEX.md`. If the library isn't installed on this machine, say so, say that deslop
wasn't copied and `/done --sweep` will skip it, and carry on without it. Without this
opt-in, `/done --sweep` skips deslop too: say so in the report.

### Fit files

Only if they're missing, with one exception: the two sections below. If the floorplan
opt-in drew a map, start from `node floorplan/query.mjs overview` (its parts, flows and
file descriptions) and read the code only to confirm what the map says. Read the code and
write down what it already does, not what it should do: `DESIGN.md` (tokens, components,
layout and naming patterns) and `CONSTRAINTS.md` (dependencies policy, error handling,
test style, what must not change). Mark each one you write `Status: draft, written by
/setup` at the top.

Write `DESIGN.md` only when the repo has UI. Without UI, skip it: don't write a
placeholder or a "no UI" version, and say in your report that you skipped it and why.

End every `CONSTRAINTS.md` you write with two sections, copied as they are: `## Structure`
from `templates/CONSTRAINTS-structure.md`, then `## Slop` from
`templates/CONSTRAINTS-slop.md`. Their lines are defaults for me to edit for this repo.
When `CONSTRAINTS.md` already exists without one of those headings, show me the missing
section appended to it as a diff and wait for my yes, as for `CLAUDE.md`. If nobody is
there to answer, write what is missing to `CONSTRAINTS.kit.md` beside it and say so. Never
change a section whose heading is already there.

### Screenshots

Off unless I pick it, because it takes time on every card. When a card merges, opens a PR
or stops for me, the runner runs one command that saves pictures of the screens, and the
shell shows them. They stay on this machine, in `.rachetari/shots/<card>/`.

- Use the repo's own screenshot command when it has one that can write its `.png` files to
  the folder named by `RACHETARI_SHOTS_DIR`. Otherwise, when the repo already has
  Playwright, write a short `scripts/card-shots.mjs`: it starts the app on test data, opens
  the main screens at the size the app is made for, and saves one named picture of each.
  Without Playwright, leave this off and say what is missing. Never add a dependency for it.
- Run it once with `RACHETARI_SHOTS_DIR` set to a temporary folder. Tell me how long it
  took and show me the pictures before you turn it on.
- Turn it on with `node ${CLAUDE_SKILL_DIR}/rachetari-json.mjs --screenshots "<command>"`,
  and tell me that `--screenshots off` turns it off.

### Day and night folders

Write `days/DAY.md` (from `templates/days/DAY.md`, the template for `days/<date>.md`, the
day doc `/plan` reads) and `nights/` (with a `.gitkeep`), where run reports go.

## Re-runs and `--update`

When my notes say `--update`, first run `node <kit>/install.mjs --apply .` from the repo
root, where `<kit>` is the kit folder this skill came from (`pnpm kit:install` refreshes
this machine's copy, and `node <kit>/install.mjs --check` says whether it is stale). It
re-applies only the whole-file templates: `BACKLOG.md`, `cards/TEMPLATE.md`, the `plan`
command's files and the role files always, and the opt-in templates `CHECKLIST.md` and
`days/DAY.md` only where the repo already has them. Missing is written, identical is left,
different gets a `<name>.kit.<ext>` copy beside it. It skips the `.claude/skills/plan/`
files when the repo gitignores `.claude/skills/` or the user-level `plan` is current, and
prints what it skipped: say so in the report. For each `.kit` copy it prints, when the
checklist is there, add under `hygiene`: `- [ ] merge <name>.kit.<ext> into <name>.<ext>
(hygiene) · check: no *.kit.* file is left outside .git`. Then carry on with the steps.
