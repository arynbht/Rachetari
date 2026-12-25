# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-21, cloud session, branch `claude/hopeful-lovelace-mqxzmi`.

## Capsule

- `main` stops at PR #97 and `develop` at #124. Everything since is on this branch, in
  draft PR #129 against `develop`: #125, #127, #128, #126's packages, refit 4.15 and
  4.18, the pstack list, the rename (D-22), role files (D-23), config (D-24), the
  four-reviewer review, fixes for review steps 1 to 8, and the independent evaluation's
  changes (`docs/evaluation-2026-12-21.md`).
- Built since the evaluation: local run records and `budget.cardUsd` (4.19), the fast
  lane `rachetari fast` with a review sized to the diff (5.6), `rachetari status` and
  notifications (4.20). Four agents in worktrees, all merged here:
  - the runner for full-stack repos: `integration`, hotfix bases by PR, `agentEnv.pass`,
    `commands.setup` and `commands.e2e`, per-package `node_modules`;
  - rules retuned: a migration in scope ends as a PR, needed test edits allowed, cards of
    about 10 files, the auth glob narrowed;
  - a minimal `/setup` with opt-ins and a trunk choice;
  - `/done` tests only what changed (`--full`, `--sweep`), a branch-age warning, the
    idea inbox.
- `main`, `master` and `staging` are never merged into locally, even as the integration
  branch: a trunk repo gets every card as a PR.
- Checks on 2026-12-21: `pnpm check` passes (113 test files, 868 passed, 3 skipped;
  lines 62.8%). Desktop e2e, a real `rachetari run`, a real fast lane and a real toast
  are UNTESTED.
- Pushing works for this session's branch only; tags and other branches get HTTP 403,
  so the remote cleanup is the owner's to run.

## Threads

- [open PR #129] This branch, against `develop` (draft). Contains #125, #127 and #128.
- [done] Shell extras dropped (live dev shell, Mermaid, Settings page); the Map tab
  stays as the floorplan view and the theme is a sidebar button (D-25).
- [done] `/plan` starts from a floorplan map: `plan.mjs map`, then build, refresh or use
  it (D-25). UNTESTED with a real map: the plugin isn't installed in the cloud session.
- [waiting on owner] Create `staging` from `main`: sessions can't (proxy and hook).
- [done] Review step 8 and the evaluation's changes 1 to 4 (above).
- [waiting on owner] Evaluation change 5, packaging: Electron and Playwright out of the
  root install, a published `rachetari` binary, one card store, the judge on `claude -p`.
- [planned, not started] Refit 4.16 lanes, 4.17 stacked cards, 4.21 to 4.23.
- [planned, not started] Comment sweeps, one package each, starting with engine.
- [planned, not started] Remote cleanup: archive tags, then delete 25 branches.

## Owner's open calls

- Mark PR #129 ready and merge it into `develop`? Your settings deny both to sessions.
- Run `git push origin origin/main:refs/heads/staging` to create `staging`, and add it to
  the ruleset that blocks deleting and force-pushing.
- Try `/plan` on an in-progress repo with the floorplan plugin installed.
- In GitHub settings, allow only merge commits for PRs into `staging` and `main`, so
  promotions stop conflicting.
- The agents' questions, with the default taken until you say otherwise:
  - A migration counts as approved when it is in the card's Files in scope (not parsed
    from the criteria). Keep?
  - /plan still tiers a migration card `needs-you`. Keep?
  - The defaults bumped to kit 0.2.0 for the narrower auth glob. Fine, or edit 0.1.0 in
    place because no repo ran /setup with it?
  - SCOPE.md now says a risk-path card "never merges unattended" (it was "never runs").
    Confirm?
  - A failing `commands.setup` step (Docker down) gets a builder fix round. Hold it as
    infrastructure instead?
  - /done uses `commands.tests` as is, which may be the full suite. Add a separate
    affected-tests field?
  - `/park --idea` on a card branch goes to the card's Parked, tagged `[idea]`. Fine?
  - A non-interactive /setup takes the develop flow. Trunk instead?

## Owner's rulings this session, word for word

- "For the open questions from PR 128, use the recommended item"
- "in the post mortem, drop the one lane by defualt"
- "I dont know how to properly handle hooks, use the efficient and lightweight method"
- "is is possible to delay the judge to run at the end of a session once everything is
  in a 'pre-check' stage so we don't bottle at the judge and keep waiting over and over?"
  (built as 4.18)
- "yes, write the packages and finish PR mode. Also resume the backlog items that I put
  on hold"
- "I want a full list of PSTACK items that are helpful, and then a more refined list of
  what would be helpful for this project. Then, start working through everything" (D-21)
- "Do the rename.Work out the role files. Do what you think best on config changes.
  Ignore turso." (D-22, D-23, D-24)
- "Also make sure you create a PR for everything and get it into develop"
- "Start fixing everything in sequence"
- "Create the staging branch. We'll remove Turso, it was just a thought. We can remove
  the desktop extras, but I would still like to have a place to see Floorplan." (D-25)
- "I am going to keep the shell. Beyond that, I would like an agent spun up whose only
  job is to evaluate the efficiency, lightweightness, and relevance to an actual full
  stack dev who would use it"
- "Yes, record locally and build the fast lane. Continue working on the fixes that were
  needed before the evaluator report. Then, categorize the feedback from the evaluator
  and start working on fixing those in parallel as well"

## Next move

Merge PR #129 into `develop`. Then the first real `rachetari run` on two or three small
approved cards, and one `rachetari fast` on a typo, in a small repo, so PR mode, the
judge at the end, the fast lane, local metrics and the notifier run for real. Read the
result with `rachetari status` and `node scripts/report-week.mjs --metrics
.rachetari/metrics`.
