# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-25, cloud session, branch `claude/ready-to-use`.

## Capsule

- The system has been run for real, start to finish, on a small new project with real
  Claude agents: `/setup`, `/plan`, `rachetari run`, a question answered and resumed from
  the shell, a merge conflict rebuilt, the fast lane, a run killed halfway and resumed, a
  card delivered as a pull request and squash-merged. How to use it: `docs/start-here.md`.
- `claude/ready-to-use` holds every open pull request (#132, #133, #134, #135, #137 to
  #142) and the fixes that trial led to. `develop` stops at #130.
- Checks on 2026-12-25: vitest 1033 passed, 3 skipped; lint, types, format and boundaries
  clean; the window tests are in the pull request.
- UNTESTED: Windows for what this branch adds (starting and stopping a run from the shell,
  `npm`/`pnpm` checks started as `.cmd`); a real `gh pr create` from the trial, where a
  stand-in answered; `/plan` with the floorplan plugin.

## Threads

- [open PR] `claude/ready-to-use` into `develop` (draft). Merging it closes the others.
- [open PRs] #132 to #135 and #137 to #142, the same work one topic at a time, for reading.
- [waiting on owner] The Windows crash test in #132.
- [waiting on owner] Packaging: Electron and Playwright out of the root install, a
  published `rachetari` command, one card store, the judge on `claude -p`.
- [parked] The `runLoop` split, after the first real run on an owner's project.
- [built, on `work/lanes`] Refit 4.16 lanes: up to three cards at once.
- [planned, not started] Refit 4.17 stacked cards, 4.21 to 4.23.
- [planned, not started] Remote cleanup: old branches on origin.

## Owner's open calls

- Mark the `claude/ready-to-use` pull request ready and merge it? Settings deny both to
  sessions.
- Add `staging` to the ruleset that blocks deleting and force-pushing.
- In GitHub settings, allow only merge commits for PRs into `staging` and `main`, so
  promotions stop conflicting. PRs into `develop` can use any merge button.
- Defaults taken until you say otherwise:
  - A migration counts as approved when it is in the card's Files in scope.
  - /plan tiers a migration card `needs-you`.
  - SCOPE.md says a risk-path card "never merges unattended" (it was "never runs").
  - A failing `commands.setup` step (Docker down) gets a builder fix round.
  - /done uses `commands.tests` as is, which may be the full suite.
  - A machine never measured by `/setup` builds up to three cards at once, two under 4 GB
    of free RAM.
  - A delivered card's file is set to `status: done` on its own branch.

## Owner's rulings this session, word for word

- "All I ask for is an appropriate UI developed through the Impeccable, Taste, and Emil
  Kowalski skill for the shell so it doesn't look so bland, if possible"
- "for screenshots, make it optional on setup if the user wants that, since taking ss
  takes up a lot of time, but still build it in"
- "is health absorbing the various disciplines (ui, security, cicd) lists that were
  previously present? I don't want to lose those since they keep a constant reminder of
  all the checks that need to be present and remembered to prevent something terrible from
  happening"
- "Work on testing, improving, and finalizing the rachetari system so I can start,
  finally, after 2 months, use it on actual projects"

## Next move

Merge the `claude/ready-to-use` pull request, then follow `docs/start-here.md` on a real
project with two or three small cards and `"deliver": "pr"`. What goes wrong there decides
what is built next.
