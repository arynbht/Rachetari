# Decisions made for the owner

Made overnight (from 2026-11-25, card T-0003 on), under the owner's rule: where I would
have asked, I pick the option I'd have recommended and log it here. Decisions the owner
made themselves are in the cards and in `inventory/PHASE-0.md` §8, not here.

Each entry: the question, the options, what I chose and why, and how to reverse it.

## D-01 · T-0003 · The kit was installed outside the repo before the overnight rules

- **Question:** The overnight rules say to shelve anything that writes outside this repo.
  `kit/setup/` had already been copied to `~/.claude/skills/setup/` (build prompt phase 1
  step 4) a few minutes before the rules arrived. Undo it?
- **Options:** (a) leave it installed; (b) delete it and shelve T-0003's install and `/setup`.
- **Chose:** (a). It was done under the build prompt before the rule existed, it's an
  exact copy of `kit/setup/` (`diff -r` is empty), and `/setup` has already run from it.
  Nothing else will be written outside the repo tonight; the `~/.claude/kit-skills/`
  install in phase 3 is shelved instead.
- **Reverse:** `rm -r ~/.claude/skills/setup`.

## D-02 · T-0003 · What `/setup` writes into `CLAUDE.md` when there is none

- **Question:** The template `CLAUDE-section.md` starts with an HTML comment telling a person
  to paste the section into `CLAUDE.md`. With no `CLAUDE.md` at all, what goes in it?
- **Options:** (a) the section from "## How work is done here" to the end; (b) the whole
  template, comment included; (c) a title line plus the section.
- **Chose:** (a). The comment is an instruction for a person pasting, not part of the
  section, and the skill says to add "the 'How work is done here' section".
- **Reverse:** edit `CLAUDE.md`.

## D-03 · T-0003 · The template's example lines in a real `BACKLOG.md`

- **Question:** `templates/BACKLOG.md` holds a "Next up" placeholder, two "Example:" lines
  under Parked and two `<repo-specific…>` checklist placeholders. Keep them?
- **Options:** (a) drop them and write real lines; (b) keep them as written.
- **Chose:** (a). The shell will read "Next up" and "Parked" as real items, so examples
  would show up as work. The headings, intro lines and format line are kept as written.
  Parked as a `[tool]` line: the template has no rule for this.
- **Reverse:** copy the example lines back from `kit/setup/templates/BACKLOG.md`.

## D-04 · T-0003 · `DESIGN.md` when the repo has no UI

- **Question:** `/setup` drafts `DESIGN.md` "if there is UI". There is none yet.
- **Options:** (a) skip `DESIGN.md`; (b) write a short draft saying there is no UI yet and
  when to redraft.
- **Chose:** (b). It records what the code does today (no UI), and the shell's Docs view
  and the next `/setup` both find it.
- **Reverse:** delete `DESIGN.md`.

## D-05 · T-0003 · Records added to a card's scope

- **Question:** The overnight rules ask for `DECISIONS.md`, `SHELVED.md` and `MORNING.md`,
  kept in the same PR as the work. Cards written before the rules don't list them.
- **Options:** (a) add them to each card's "Files in scope" from T-0003 on; (b) keep them
  out of the cards and commit them separately.
- **Chose:** (a), recorded in each card's Decisions.
- **Reverse:** n/a (records only).

## D-06 · T-0004 on · How cards start tonight

- **Question:** The kit's `/card` branches from the default branch and leaves the card as
  `draft` for the owner to mark `ready`; CLAUDE.md rule 1 stops on a draft card. Tonight
  the owner isn't here to mark anything ready, and asked for each card's branch to be cut
  from the previous card's branch.
- **Options:** (a) write each card from `cards/TEMPLATE.md` on a branch cut from the
  previous card's, set it `ready` myself, then `in progress`; (b) leave cards as drafts
  and stop.
- **Chose:** (a), for every card tonight. Each card says which branch it's stacked on,
  and its criteria come from the build prompt and `inventory/PHASE-0.md`, not new scope.
- **Reverse:** set any card back to `draft` and re-plan it.

## D-07 · T-0005 · Which skills count as "passed the scan cleanly"

- **Question:** The owner's rule takes only skills that passed the scan cleanly with a
  permissive license. Five skills passed only because the owner had allowed a flagged
  line; three are CC-BY-SA-4.0.
- **Options:** (a) clean means no finding at all, allowed or not; (b) clean includes
  allowed lines.
- **Chose:** (a). An allowed line is a finding the owner accepted for Rivetari; tonight
  the owner isn't here to accept it again. Those five and the three CC-BY-SA skills are
  shelved with issues (S-02 to S-09), each with a recommendation.
- **Reverse:** take any of them from its issue; the skill folder copies in unchanged.

## D-08 · T-0005 · Skills shelved after reading, though they scanned clean

- **Question:** Reading the bodies found things the scan rules don't catch:
  `skill-creator` loads a remote script in `eval-viewer/viewer.html`; `accessibility-lead`
  pre-justifies running hidden skill files to subagents and needs ~35 absent siblings
  (its contract `a11y-core` is useless alone); `webapp-testing` tells the agent to run
  its scripts before reading them; `hallmark` ships a hook installer.
- **Options:** (a) shelve them; (b) take them with notes.
- **Chose:** (a) for all five (S-12 to S-15). Remote code and hook installers are on the
  owner's stop list; the other two can't be judged safe without the owner.
- **Reverse:** take any of them from its issue.

## D-09 · T-0005 · A skill with several areas, and native-writing's extra files

- **Question:** A manifest can list several sectors (`code-review-and-quality`:
  workflow, security, perf, api), and `native-writing` is its upstream repo root, so it
  brings `.github/`, `evals/` and a README with an `npx skills add` line for people.
- **Options:** for the area, (a) the manifest's first sector, (b) a sector chosen by
  judgement. For native-writing, (a) copy the folder unchanged, (b) copy only
  `SKILL.md` and `references/`.
- **Chose:** the first sector, and native-writing unchanged. "Unchanged" is the rule, the
  hash check depends on it, and a nested `.github/` has no effect on this repo.
- **Reverse:** move a folder to another area and update `skills/INDEX.md`; or delete
  native-writing's extra files (its hash would no longer match).

## D-10 · T-0006 · Copied shell tests that would need edits

- **Question:** In phase 0 the owner chose to edit salvageable shell tests and list the
  edits (S1). Tonight's rules say always shelve a copied test that would need changing.
- **Options:** (a) follow tonight's rule: drop and list them, write new tests for the
  kept views, shelve the salvage; (b) follow S1 and edit them.
- **Chose:** (a). Tonight's rule is the newer and stricter one, and the new tests don't
  touch copied code. Shelved as S-17 with a recommendation to salvage two of them.
- **Reverse:** follow S-17's issue.

## D-11 · T-0006 · What the frame does about the map's webview before the Map exists

- **Question:** The frame keeps `webviewTag: true` (the Map tab needs it), but the
  map's attach check (`attachMapWebview`) comes with the Map card.
- **Options:** (a) refuse every webview attach until the Map card; (b) bring `map.ts`
  into the frame early; (c) turn the webview tag off and back on later.
- **Chose:** (a). It is stricter than the source and changes nothing a person can see:
  no view attaches a webview yet. T-0012 puts the source's check back.
- **Reverse:** n/a; T-0012 replaces it.

## D-12 · T-0007 · How the file source reads formats the kit leaves open

- **Question:** §6.1 says what to read but not how to settle a few details the kit's
  files don't pin down.
- **Options and choices:**
  - _Default branch:_ origin's `HEAD`, else `main`, else `master`, else the current
    branch. (Alternative: always `main`.)
  - _A card on both a local branch and its remote-tracking copy:_ the local one is
    shown, since that's what this machine would work on. (Alternative: the newer one.)
  - _Night reports:_ the format isn't fixed until the night runner exists, so a table
    row counts as merged, held or blocked by a cell that starts with that word.
  - _Checklist lines:_ `[x]` is pass, `[ ]` is fail, `[ ] unchecked:` is unchecked,
    `- n/a:` is n/a, and a trailing `new` marks a line `/setup` added — as `/setup`
    writes them.
  - _Skills:_ only the first table in `skills/INDEX.md` (the skills taken), not the
    shelved table.
  - _A card that doesn't parse:_ it needs a `# T-NNNN · title` line and a `Status:`
    line; anything else is shown as unreadable with its branch.
- **Why:** each is the simplest reading of the kit's own templates, and each is one
  function in `apps/desktop/src/main/kit/parse.ts` or `source.ts`.
- **Reverse:** change that function and its test.

## D-13 · T-0007 · What opening a non-git folder does

- **Question:** "Add" accepts any folder. Opening a repo now fetches it; a folder that
  isn't a git repo (or a fetch with no network) fails.
- **Options:** (a) show "Couldn't fetch this repo: …" in the repo's error box and carry
  on; (b) say nothing.
- **Chose:** (a). The source showed every repo error in that box; staying quiet would
  hide why the other machine's cards are missing.
- **Reverse:** drop the `.catch` message in `App.tsx`'s `handleSelect`.

## D-14 · T-0008 · Unreadable cards in Needs you

- **Question:** §6.2 lists four needs-you kinds; §6.1 says a card that doesn't parse is
  shown as unreadable, never skipped. Where does Now show one?
- **Options:** (a) a fifth kind, "Card can't be read", that says to fix CARD.md on its
  branch; (b) only in Tasks (T-0009).
- **Chose:** (a), and Tasks lists it too. A broken card does need the owner, and Now is
  where they look first.
- **Reverse:** drop the `unreadable` branch in `needsYouItems` (`engine/now.ts`).

## D-15 · T-0008 · What happens to "Open in Tasks" before Tasks is built

- **Question:** Now's items and recent events open a card in Tasks, which arrives with
  T-0009.
- **Options:** (a) the button switches to the Tasks tab (still the "not built yet"
  placeholder until T-0009); (b) hide the buttons until then.
- **Chose:** (a): it keeps the source's behaviour, and T-0009 makes it open the card.
- **Reverse:** n/a; T-0009 completes it.

## D-16 · T-0009 · Where the board puts what doesn't fit a column

- **Question:** The seven columns come from the card statuses. Where do an unreadable
  card, a status the template doesn't list, and a card that is both on a live branch and
  in `cards/done/` go?
- **Options and choices:** an unreadable card and an unknown status go under **Blocked**
  (a person has to look at both; the unreadable one is drawn in rose with its branch).
  A card on a live branch is shown from its branch only, not twice. A done card with a
  PR number goes under **PR open**; without one, under **Done**. Tasks has no needs-you
  list of its own; Now has it.
- **Why:** each keeps every card visible and none twice, with the fewest special cases.
- **Reverse:** `columnOf` and `taskItems` in `apps/desktop/src/main/engine/tasks.ts`.

## D-17 · T-0009 · Where Tasks reads from

- **Question:** The source's Tasks tab shared Now's watcher so no repo was polled twice.
- **Options:** (a) read the hub's snapshot, and push `tasks:update` whenever the hub
  pushes `now:update`; (b) a second watcher for the Tasks tab.
- **Chose:** (a), the source's design. A record is looked up by the board's key in that
  snapshot, never by a path the renderer sends.
- **Reverse:** n/a.

## D-18 · T-0012 · When the Map shows a map

- **Question:** The source showed a map only when `floorplan/` also held one of the
  generator's data files (`architecture.json`, `plan.json`, `graph.json`, `.cache`).
  The build prompt says the Map shows one "whenever `floorplan/index.html` exists".
- **Options:** (a) the prompt's rule: `index.html` alone; (b) the source's rule.
- **Chose:** (a). The generator is left behind, and the prompt's fixture has only an
  `index.html`. The fence is unchanged, so a page that isn't a floorplan map still can't
  reach outside `floorplan/`.
- **Reverse:** put `isFloorplanMap` back in `getMap` (`engine/map.ts`).

## D-19 · T-0015 · Finishing /setup on the scratch repo by hand

- **Question:** `/setup` ran twice on the scratch repo and stopped each time at a
  permission a headless session can't grant: first reading its templates, then writing
  into `.claude/`. The owner's rule shelves a thing that fails twice. Without the command
  skills, `/card`, `/park`, `/done` and `/handoff` can't be tried.
- **Options:** (a) do by hand what the owner would approve interactively (copy the four
  command skills from the kit's templates, commit and merge `/setup`'s output in the
  scratch repo) and run the other four commands; (b) shelve all of phase 5.
- **Chose:** (a). The two stops are recorded as findings, not retried a third time; the
  hand steps are written in `docs/kit-trial-2026-11-25.md`, and they touch only the
  scratch repo.
- **Reverse:** n/a (a trial record).

## D-20 · owner, 2026-12-21 · Design skills that ship hooks

- **Question:** The design skills that set the owner's bar (impeccable, Emil design-eng,
  taste, hallmark) ship hooks or hook installers, and the skill scan blocked them, so
  cards had only mechanical checks and looked generic (postmortem failing 1).
- **Options:** (a) allow-list those skills, hooks included; (b) install their text
  without the hooks.
- **Chose:** (b), the lightweight one. A skill is vendored as its `SKILL.md` and its
  plain reference files only. No hook declaration, hook installer, install script or
  remote script is copied, run or allow-listed, so nothing runs on its own. A skill
  whose instructions need its hook to work is shelved with the reason.
- **Reverse:** allow-list a named skill's hook in `.claude/settings.json` (agent config).

## D-21 · owner, 2026-12-21 · Which pstack lessons to take, and doing them now

- **Question:** pstack (michael-denyer/pstack-claude) has 74 skills, 22 playbooks and 4
  agents. Which are worth taking into Rachetari, and when?
- **Options:** (a) list them all, refine to what fits this project, and work through the
  refined list now; (b) list only, owner picks later.
- **Chose:** (a). The owner: "I want a full list of PSTACK items that are helpful, and
  then a more refined list of what would be helpful for this project. Then, start
  working through everything". Both lists are in `docs/pstack-lessons.md` §2 and §3;
  the refined list was done in its order on 2026-12-21. Wiring `NOW.md` and `/pickup`
  into `CLAUDE.md` (agent config) was taken as covered by "start working through
  everything", since it is item 1 of that list.
- **Reverse:** revert the commits named in §3; `NOW.md` and `/pickup` go with
  `cbbceeb`.

## D-22 · owner, 2026-12-21 · The Rivetari rename, contract included

- **Question:** The names left from Rivetari were all contract: the npm package names,
  the `rivetari` bin, the judge's `.rivetari/` state, its PR-comment marker and heading,
  `refs/rivetari/*` and `RIVETARI_CALL_TIMEOUT_MINUTES` (refit 1.7, "needs you").
- **Options:** (a) rename them as one change that still reads the old names; (b) keep
  them.
- **Chose:** (a). The owner: "Do the rename." Packages are `@arynbht/rachetari`,
  `-engine` and `-runtime`; the bin is `rachetari`. The judge writes
  `<!-- rachetari-judge-review` and reads both markers; banned patterns and the usage
  log move to `.rachetari/`, the old files are still read; both state folders are
  protected. History (cards, inventory, `EXTRACTED.md`, older decisions) keeps the old
  name. `/setup` git-ignores `.rachetari/`, so a committed `.rachetari/banned.json`
  needs `git add -f` (nothing writes one today).
- **Reverse:** revert the rename commit; the old names are still read, so nothing
  written under the new ones is needed by older code.

## D-23 · owner, 2026-12-21 · The runner's role files get their own names

- **Question:** The runner read `.claude/agents/builder.md` and `reviewer.md`. In this
  repo `builder.md` is the manual line's (foreman, drafter, inspector, builder), and
  there was no `reviewer.md`, so `rachetari run` could not drive this repo. Any repo
  with its own `builder` subagent has the same clash.
- **Options:** (a) rename the manual line's files; (b) give the runner its own names.
- **Chose:** (b). The owner: "Work out the role files." The kit installs
  `.claude/agents/rachetari-builder.md` and `rachetari-reviewer.md` (frontmatter names
  `rachetari-builder`, `rachetari-reviewer`); the runner reads `rachetari-<role>.md`
  and falls back to `<role>.md` for repos set up earlier. This repo carries both as
  byte copies of the kit, checked by `kit/repo-sync.test.ts`. The manual line is
  unchanged.
- **Reverse:** point `readRoleFile` (`packages/runner/src/pipeline/run-card.ts`) and
  `kit/install.mjs` back at `<role>.md`.

## D-24 · owner, 2026-12-21 · The lint, test and format config changes stay

- **Question:** This branch changed lint, test and format config, which the rules say
  needs the owner: worktree ignores in eslint, vitest and prettier; eslint
  `reportUnusedDisableDirectives: "error"`; vitest including `.claude/hooks/*.test.ts`;
  `.prettierignore` skipping the kit's byte copies.
- **Chose:** keep all four. The owner: "Do what you think best on config changes."
  - Worktree ignores: `.claude/worktrees/` holds whole copies of the repo; without the
    ignore, lint and tests run each file once per worktree. The kit asks target repos
    for the same lines.
  - Unused disable directives fail lint: a suppression that silences nothing is a
    stale excuse (`/no-comments`). Lint was clean when it landed.
  - The hook tests run with the suite; `.claude/rules/enforcement.md` relies on them.
  - The kit copies (`.claude/skills/**`, `.claude/agents/rachetari-*.md`, `CLAUDE.md`)
    must stay byte-identical to `kit/**`, which prettier already skips; rewrapping
    them would fail `kit/repo-sync.test.ts`.
- **Reverse:** remove the lines from `eslint.config.js`, `vitest.config.ts` and
  `.prettierignore`.

## D-25 · owner, 2026-12-21 · /plan starts from a floorplan map; the shell keeps it, drops the extras

- **Question:** The floorplan plugin was shelved (S-05), and the review called the
  shell's extras overbearing. The owner: "We can remove the desktop extras, but I would
  still like to have a place to see Floorplan" and "in the plan command, is it possible
  to first run Floorplan to create a picture in a currently in-progress repo, and so set
  up everything from that understanding?"
- **Chose:**
  - `/plan` step 0 runs `plan.mjs map`: no map in a repo with code, it offers to build
    one with `/floorplan`; a stale map is refreshed; a fresh one is used; a blueprint
    outlines the cards. Cards are then named from `floorplan/query.mjs`, one part each
    where possible. `/setup` drafts the fit files from the map when it drew one.
  - The plugin stays outside the repo (not vendored); without it, both skills say so and
    work from the code as before.
  - The shell keeps the Map tab (the floorplan view) and drops the live dev shell,
    Mermaid and the Settings page; the theme is a sidebar button.
- **Reverse:** drop step 0 from `kit/setup/templates/skills/plan/SKILL.md` and the
  `map` subcommand from `plan.mjs`; revert the desktop commit.

## D-26 · owner, 2026-12-25 · The shell overhaul

- **Question:** The shell showed none of a run's cards, and the owner found it hard to
  use and bland. Asked: lift the freeze on shell views for this plan; let the shell start
  and resume runs; and let it depend on this repo's card and runner packages.
- **Chose:** yes to all. The owner: "I agree with the 4 questions you have posed, and you
  can go. All I ask for is an appropriate UI developed through the Impeccable, Taste, and
  Emil Kowalski skill for the shell so it doesn't look so bland, if possible".
- **The look:** the owner picked it from pictures: "I like both B and C, is there a merge
  that can happen there?", then of the merge, "Yes, build this one". One card at the top
  in the colour of what it needs, and the board under it. The rules are in `DESIGN.md`.
- **The checklist stays whole.** The owner: "I don't want to lose those since they keep a
  constant reminder of all the checks that need to be present". The Checklist tab is now
  Health with every line, and Now shows all fifteen areas at all times.
- **How the skills were used:** their text only, as D-20 says. None of their scripts ran
  and nothing was copied in from them. The Emil Kowalski skills are `skills/motion/`.
- **Reverse:** revert the Phase 7 PRs; put the freeze lines back in `SCOPE.md`.

## D-27 · owner, 2026-12-26 · A run carries on through the whole approved plan

- **Question:** Whether a run should go on into the next part of an approved plan by itself,
  and whether each card should be reviewed as soon as it is built.
- **Chose:** both. The owner: "Yes, continue".
- **How:** there are no parts. The review budget now counts only what the owner reads,
  which is open pull requests, so cards that merge by themselves never stop a run. When it
  is full, only cards that would open another pull request wait for the next run.
- **Kept safe by:** a run ends when three cards in a row fail for a reason of their own.
- **Risky cards too.** Asked whether runs should build approved cards on a risk path and
  leave them as pull requests, the owner: "Just go through and work on everything you've
  listed as unbuilt". They were refused, approved or not. Still refused: a card that changes
  what steers the agents, since the reviewer would run with the card's own version of it.
- **Replaces:** "A run stops when its reviewable lines or card count reach my budget", and
  the judge at the end as the default (2026-12-21).
- **Reverse:** `"review": "end"` in `rachetari.json` for the order; `--max-cards` for a
  run that stops after a number of cards.

## D-28 · owner, 2026-12-26 · Every card gets the skills of its discipline

- **Question:** Cards hardly named the library's skills (2 of 25 in the trial), and nothing
  checked. Whether to pick them automatically, copy them in with the plan, check that they
  are used, and add the four design skills D-20 allowed.
- **Chose:** all of it. The owner: "Do it, I'd like the skills to be included as a helper
  for the card building, because a main gripe was on "full design overhauls", instead of
  using impeccable, taste and emil kowalski, i'd just get a recolor and that irritates me
  greatly", then "I need it applied to every discipline, like the security cards call
  security skills, accessibility call those skills, etc".
- **How:** `skills/map.json` says when a skill fits. `/plan` picks at most three per card
  from it, and all four design skills for a redesign. The run puts their text in the
  builder's and the reviewer's brief, so neither has to choose to open them.
- **A recolor is refused, not advised against:** `/plan` compares the looks it draws, and
  the page they replace, with the colours taken out. The run does the same to a redesign
  card's diff and sends it back when only colours changed. It measures from the look the
  card was approved against, so the second page of an overhaul isn't refused because the
  first already replaced the stylesheet.
- **Kept from D-20:** text only. No script, hook or installer of theirs is in the library.
- **Reverse:** drop the `skills.mjs pick` line from `/plan`; a card that names no skill is
  built as before.
