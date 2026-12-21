# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-21, cloud session, branch `claude/hopeful-lovelace-mqxzmi`.

## Capsule

- `main` stops at PR #97. The real work since then is on `develop` and in open PRs
  #125, #127 and #128.
- This branch is `main` with #125, #126, #127 and #128 merged in. On top of that:
  - owner decisions recorded;
  - two dangerous bugs fixed;
  - the runner fixes from the postmortem;
  - refit 4.15 (PR mode) and 4.18 (judge at the end of a run);
  - packages 4.19 to 4.23 written.
- Checks on 2026-12-21, after the last commit: typecheck passes, eslint and prettier
  are clean, and the whole vitest suite gives 92 files, 740 passed, 3 skipped (desktop
  unit tests included). Desktop e2e was not run (UNTESTED).
- A real `rachetari run` with the end-of-run judge has never been done (UNTESTED).
- **Blocked:** GitHub refuses pushes from cloud sessions (Claude GitHub App not
  connected). Until the owner reconnects, this branch exists only in that container.

## Threads

- [open PR #125] WorkStep trial findings.
- [open PR #127] Pilots postmortem.
- [open PR #128] Dinner-test PR 1, runner outcome classes.
- [in flight claude/hopeful-lovelace-mqxzmi] Refit 4.15 and 4.18: built, unit-tested.
- [in flight claude/hopeful-lovelace-mqxzmi] Kit fixes for any project, done and
  unit-tested:
  - neutral builder and reviewer role files, with the check commands in the brief (F6,
    F28);
  - `.rachetari/` added to `.gitignore` (F7);
  - preflight refuses a card whose skills are missing (F25, first half);
  - eslint, vitest and prettier ignore `.claude/worktrees/`;
  - trial findings marked.
- [planned, not started] F25 second half: `/plan` installs the skills a card names.
- [planned, not started] Refit 4.19 to 4.23 (records, `rachetari status`, queue and
  workers, Open Design trial, SEO and Coolify checklist lines).
- [planned, blocked on push] Remote cleanup:
  - push the `archive/*` tags;
  - delete 7 superseded branches and 18 merged ones (list in BACKLOG.md, Parked).

## Owner's open calls

- Reconnect GitHub for cloud sessions (claude.ai, connect GitHub; install the Claude
  GitHub App on the repo). Every push depends on it.
- Wire `NOW.md` into the process: a line in `CLAUDE.md`, `/handoff` for sessions without
  a card, and a new `/pickup` skill. This is agent config, so it needs a yes.
- Which items from `docs/pstack-lessons.md` §2 "Take now" to build.
- The Rivetari rename that's left is all contract: the npm package names, the `rivetari`
  bin, the `.rivetari/` paths, the judge's PR-comment markers and `refs/rivetari/*`
  (refit 1.7, "needs you"). Rename them as one package, still reading the old markers,
  or keep them.
- This repo's own `.claude/agents/builder.md` is the manual line's, and there is no
  `reviewer.md`. Before `rachetari run` drives this repo, the manual line's files need
  new names, or the runner needs its own role path (BACKLOG, Parked).
- `eslint.config.js` and `vitest.config.ts` now ignore `.claude/worktrees/` (a lint and
  test config change, made under "fix everything noted"). Revert it if you disagree.
- Rotate the Turso token pasted in chat on 2026-12-09 (not confirmed done).

## Owner's rulings this session, word for word

- "For the open questions from PR 128, use the recommended item"
- "in the post mortem, drop the one lane by defualt"
- "I dont know how to properly handle hooks, use the efficient and lightweight method"
- "is is possible to delay the judge to run at the end of a session once everything is
  in a 'pre-check' stage so we don't bottle at the judge and keep waiting over and over?"
  (built as 4.18)
- "yes, write the packages and finish PR mode. Also resume the backlog items that I put
  on hold"

## Next move

Push this branch once GitHub is reconnected, and open one draft PR for it. Then the owner
picks from the open calls; with no answer, start F25's second half (`/plan` installs
named skills) or refit 4.19 (records and budgets).
