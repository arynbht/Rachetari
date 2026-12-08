---
name: setup
description: Install the direction kit into this repo, audit the repo into a checklist, state its stage and seed the backlog. Use when the user types /setup, in a new or existing repo. Safe to re-run.
disable-model-invocation: true
---

Set this repo up, or refresh it. You never edit product code in this step.

Notes from me: $ARGUMENTS

## 1. Look before writing

- Find the stack from manifests and lockfiles. Find the commands for test, lint, typecheck
  and build from the repo's own scripts and CI. Run each one and record the result. A
  command that doesn't exist is recorded as missing, not guessed.
- Note what already exists: `CLAUDE.md`, `AGENTS.md`, `DESIGN.md`, `CONSTRAINTS.md`,
  `BACKLOG.md`, `CARD.md`, `.claude/`, CI workflows, a spec or roadmap document.

## 2. Write the kit, overwriting nothing

- Branch first. Work on the current branch, unless it's the default branch: then create
  `chore/kit-setup` from it and work there. Everything this skill writes goes on that
  branch, and step 7 commits it.
- Missing file: write it. Identical file: leave it.
- Different file: keep theirs and write the kit's version beside it as `name.kit.md`.
  For `CLAUDE.md`, propose the section as a diff and wait for my yes.
- Add the line `BACKLOG.md merge=union` to `.gitattributes`, so the lines the merger
  appends from each card's "Parked" merge without conflict.
- Sources: everything comes from this skill's own templates folder,
  `${CLAUDE_SKILL_DIR}/templates/`. The `templates/...` paths below are inside it. Do not
  write the kit files from memory.
- Files: `BACKLOG.md`, `cards/TEMPLATE.md` (from `templates/CARD.md`), `cards/done/`,
  `nights/`, the "How work is done here" section for `CLAUDE.md` (from
  `templates/CLAUDE-section.md`), and the commands `card`, `park`, `done` and `handoff`
  into `.claude/skills/` (from `templates/skills/`). Copy each command's folder whole,
  not just its `SKILL.md`, so `done/comment-report.mjs` lands beside `/done` in
  `.claude/skills/done/`. A file there that differs from the kit's is kept, with the
  kit's version beside it as `<name>.kit.<ext>`, for example `comment-report.kit.mjs`.
- Day doc and `/plan`: write `days/DAY.md` (from `templates/days/DAY.md`, the template
  for `days/<date>.md`) and install the `plan` command, both files of
  `templates/skills/plan/` (`SKILL.md`, `plan.mjs`), into `.claude/skills/plan/`. Same
  rule as the other templates: missing is written, identical is left, different is kept
  with the kit's version beside it as `<name>.kit.<ext>` (`DAY.kit.md`, `SKILL.kit.md`,
  `plan.kit.mjs`). Note for me in the report: an installed `/plan` runs `checkCard` through
  `rachetari check-card`, which arrives in WP 4.10; until it exists, check each card's
  headings by eye against format v2.
- `rachetari.json`: from the repo root, run `node ${CLAUDE_SKILL_DIR}/rachetari-json.mjs`.
  It writes the kit's defaults when the file is missing. On a re-run it replaces only the
  defaults it recognises and keeps every value I changed and every key it doesn't know
  (`${CLAUDE_SKILL_DIR}/rachetari-json.md`). Don't edit the file yourself. Exit code 1
  means it lists problems for me; 2 means it wrote nothing: say why.
- Branches and rulesets: after `rachetari.json`, run
  `node ${CLAUDE_SKILL_DIR}/branches.mjs --dry-run` from the repo root and show me what it
  would create on origin and GitHub. Run it without `--dry-run` only on my yes; with
  nobody to answer, keep the dry run's output. It creates missing `develop` and `staging`
  branches and applies the rulesets where GitHub enforces them, and never changes one
  that's there (`${CLAUDE_SKILL_DIR}/branches.md`). Keep its `checklist (hygiene):` line
  for step 4. Exit code 1 means a gap that line names; 2 means it stopped: say why.
- Worktrees: run `node ${CLAUDE_SKILL_DIR}/worktrees.mjs --dry-run` from the repo root, then without `--dry-run`. Worktrees go in the sibling folder `<repo>.wt/<card-id>`, never inside the repo (`node ${CLAUDE_SKILL_DIR}/worktrees.mjs --path <card-id>` prints one). It appends `.claude/worktrees/` to `.prettierignore` (and a legacy `.eslintignore`) and never edits `eslint.config.*` or `vitest.config.*`: for those it prints a `checklist (hygiene):` line naming what is missing, which you add under `hygiene` in step 4 as it printed it (`${CLAUDE_SKILL_DIR}/worktrees.md`). Exit code 1 means that gap; 2 means it stopped: say why.
- CI template: run `node ${CLAUDE_SKILL_DIR}/ci-template.mjs --dry-run` from the repo root, then without `--dry-run`. It writes `.github/workflows/ci.yml`, or `ci.kit.yml` beside a workflow that exists, and never over one (`${CLAUDE_SKILL_DIR}/ci-template.md`). Report the expected monthly minutes it prints. Exit code 1 means no known stack, so no template: say so. When it wrote `ci.kit.yml`, add this line under `cicd` in step 4: ``- [ ] merge ci.kit.yml into the repo's own CI, so one `ci` job is the required check (cicd) · check: .github/workflows has no ci.kit.yml``.
- CD template: run `node ${CLAUDE_SKILL_DIR}/cd-template.mjs --dry-run`, then without `--dry-run`. It writes a workflow only when the repo deploys (`cd.yml`, or `cd.kit.yml` beside the repo's own; never over one; `${CLAUDE_SKILL_DIR}/cd-template.md`). When it wrote one, add this line under `cicd` in step 4: ``- [ ] create the staging and production environments, with required reviewers on production and deploy secrets on the environments only (cicd) · check: gh api repos/<owner>/<repo>/environments``.
- Update: when my notes say `--update`, first run `node <kit>/install.mjs --apply .` from the repo root, where `<kit>` is the kit folder this skill came from (`pnpm kit:install` refreshes this machine's copy, and `node <kit>/install.mjs --check` says whether it is stale). It re-applies only the whole-file templates (`BACKLOG.md`, `cards/TEMPLATE.md` from `templates/CARD.md`, `CHECKLIST.md`, `days/DAY.md`, and `.claude/skills/plan/SKILL.md` and `plan.mjs`): missing is written, identical is left, different gets a `<name>.kit.<ext>` copy beside it (`BACKLOG.kit.md`, `cards/TEMPLATE.kit.md`, `CHECKLIST.kit.md`, `days/DAY.kit.md`, `.claude/skills/plan/SKILL.kit.md`, `.claude/skills/plan/plan.kit.mjs`). For each `.kit` copy it prints, add under `hygiene` in step 4: `- [ ] merge <name>.kit.<ext> into <name>.<ext> (hygiene) · check: no *.kit.* file is left outside .git`. Then carry on with the steps.
- Device baseline: run `node ${CLAUDE_SKILL_DIR}/baseline.mjs --if-missing`. It measures this machine into `~/.rachetari/machine.json` only when that file is missing (`${CLAUDE_SKILL_DIR}/machine.md`); report what it printed.
- Knowledge base: offer me the floorplan skill (the `floorplan` plugin's `/floorplan`),
  and only run it on my yes; with nobody to answer, skip it and say so. It writes only
  `floorplan/`, which `.gitignore` already covers. If the plugin isn't installed, say so
  and carry on without it. Which mode depends on the repo:
  - Existing repo (it has product code): ask floorplan to build the map, so later sessions
    can look things up before searching the code.
  - New repo with no code: if there's a product document (a PRD, a spec, `docs/prd.md`),
    ask floorplan for a blueprint, which drafts `floorplan/plan.json` from it, so `/plan`
    starts from a shared picture of the parts. With no document, skip it and say so.
  Never write `plan.json` or the map yourself.
- Area skills: show me `~/.claude/kit-skills/INDEX.md` and ask which areas this repo
  needs. Copy those into the repo's `skills/`, and always copy `quality/deslop` into
  `skills/quality/deslop/` as well, whatever areas I pick, because `/done` runs it. List
  everything copied in `skills/INDEX.md`. If the library isn't installed on this machine,
  say so, say that deslop wasn't copied and `/done` will skip it, and carry on without it.

## 3. Draft the fit files

Only if they're missing, with one exception: the `## Slop` section below. Read the code
and write down what it already does, not what it should do: `DESIGN.md` (tokens,
components, layout and naming patterns) and `CONSTRAINTS.md` (dependencies policy, error
handling, test style, what must not change). Mark each one you write `Status: draft,
written by /setup` at the top.

Write `DESIGN.md` only when the repo has UI. Without UI, skip it: don't write a
placeholder or a "no UI" version, and say in your report that you skipped it and why.

End every `CONSTRAINTS.md` you write with the `## Slop` section from
`templates/CONSTRAINTS-slop.md`, copied as it is: its lines are defaults for me to edit
for this repo. When `CONSTRAINTS.md` already exists without a `## Slop` heading, show me
the section appended to it as a diff and wait for my yes, as for `CLAUDE.md`. If nobody
is there to answer, write the section alone to `CONSTRAINTS.kit.md` beside it and say
so. Never change a `CONSTRAINTS.md` that already has a `## Slop` heading.

## 4. Build the checklist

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
- **Branch protection.** Under `hygiene`, the `repo.branch-protection` line is the
  branches script's `checklist (hygiene):` line from step 2, as it printed it, in place
  of the catalog's title and check. On a re-run, replace that line's text with the new
  one, keeping my stage tag.
- **Stages.** Tag each catalog line `· stage:` from the phase-to-stage table at the top of
  `sections.md`, and each starter line `foundation`. The tag is mine to change after that.
- **Checks.** Every line names its check after `· check:`. Run it, and mark the line pass
  `[x]` or fail `[ ]`. A line you can't check by a command, which includes most `manual`
  and `reviewed` controls, is `[ ] unchecked:` with what a person should look at as its
  check. It is never marked passed.
- **n/a.** A section where nothing applies keeps its heading and gets one `- n/a:` line
  saying why.
- **Re-runs.** Keep my lines and my edits, stage tags included, and only update results.
  Add new lines at the bottom of their section, marked `new`. Never add a catalog id
  that's already in the file, on any line, `n/a` ones included.
- **An old checklist.** If `BACKLOG.md` still has a "Repo checklist" section, move its
  lines into `CHECKLIST.md` as they are, each under the closest section, adding
  `· stage:` before its check, from the group it sat in. Then replace that section, heading included, with
  the one line `The checklist is in [CHECKLIST.md](CHECKLIST.md).`
- **Proposals.** A `[checklist]` line parked in a card arrives in `BACKLOG.md` via the
  merger, from the card's "Parked", and stays there as a proposal for me. Don't move it into `CHECKLIST.md`.

End this step by printing a table of the pass, fail, unchecked and n/a counts for each
section.

## 5. State the stage

The stage is the lowest stage with a failing line, read from the lines' stage tags.
Write it on the `Stage:` line at the top of `CHECKLIST.md`, as
`Stage: <name> — decided by <the lines that decide it>`, and fill in the line below it,
``Last `/setup`:``, with today's date and the branch.

## 6. Seed the backlog

Add the failing lines from `CHECKLIST.md` and any unbuilt items from a spec you found to
"Next up" in `BACKLOG.md`, in the order you'd do them, each one line. Do not draft cards.

## 7. Commit, report and stop

Commit everything this run wrote as one commit on the branch from step 2, with the
message `chore(kit): set up the direction kit`. Never push.

Tell me: the branch and the commit, the stack and commands found, files written and files
placed beside existing ones, what the `rachetari.json` script printed, what the branches script printed and whether it ran for real or as a dry run, what the worktrees script printed, whether floorplan was offered and what it built (map, blueprint, or skipped and why), whether `comment-report.mjs` landed beside `/done`, whether
deslop was copied to `skills/quality/deslop/` or not (then `/done` skips it), whether
`DESIGN.md` was written or skipped, the stage and
why, the count of passing, failing and unchecked lines, and the first three items in
"Next up". Then stop. I decide what becomes a card.
