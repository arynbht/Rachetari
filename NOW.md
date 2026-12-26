# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-26, cloud session, branch `claude/three-cards-at-once`.

## Capsule

- `develop` holds everything up to #144. Three draft pull requests sit on it, one topic
  each: a quiet shell with faster lint and types (#145), the safety floor with
  `rachetari stranger`, and up to three cards at once.
- All three merged together: vitest 1161 passed, 3 skipped; lint, types, format and
  boundaries clean.
- Timed on six real cards: 989 s one at a time, 509 s with three lanes, 480 s with
  `review: "per-card"` too, one run of each. Most of the rest is the agents thinking.
- A 53-item document became 24 cards in two runs, in 8 minutes.
- UNTESTED: Windows for all three; the scans on real GitHub; the stranger test on a real
  public site; starting the second run of a big plan from its plan file.

## Threads

- [open PRs] The three above, all drafts into `develop`. They merge in any order.
- [waiting on owner] Packaging: Electron and Playwright out of the root install, a
  published `rachetari` command, one card store, the judge on `claude -p`.
- [parked] The `runLoop` split, after the first real run on an owner's project.
- [planned, not started] Refit 4.17 stacked cards, 4.21 to 4.23.
- [planned, not started] Remote cleanup: old branches on origin.

## Owner's open calls

- Make `review: "per-card"` the default? A card that depends on another starts minutes
  sooner. The ruling of 2026-12-21 made `"end"` the default.
- Let a run carry on by itself into the next part of a big plan, once it is approved?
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

- "The goal, ultimately, is that I can give a giant doc of everything I want to do, and the
  Rachetari system just takes it, makes the cards, breaks it down into sections, and then
  gets it done as efficiently and quickly as possible."

## Next move

Merge the three pull requests and run `pnpm install` once in each checkout. Then give
`/plan` one real document and run its first part.
