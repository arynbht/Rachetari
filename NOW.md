# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-26, cloud session, branch `claude/skills-used`.

## Capsule

- One draft pull request, `claude/all-together` into `develop`, holds everything since
  #144. It contains #145, #146 and #147, so merging it with a merge commit closes them too.
- New in it, on top of those three:
  - A run carries on through the whole approved plan. It stops after three failures in a
    row. Finished cards are reviewed one by one (`review: "per-card"` is the default).
  - Approved cards on a risk path are built and left as pull requests (D-27). A card that
    changes what steers the agents (`.claude/`, `CLAUDE.md`, `rachetari.json`) is refused.
  - A card that needs an unmerged card is built on it, and its PR says which to merge first.
  - `/plan` offers looks before screens are built, and refuses a bare "go" until one is
    picked. `/setup` adds 14 website lines when it finds a site.
  - `node install.mjs` installs or updates a machine.
  - A card's parked notes reach `BACKLOG.md`. The backlog is sorted, from 260 lines to 5.
- Tried on a private copy of a real project: a 53-item document became 25 cards in 9
  minutes; one run built them in 29 minutes for $16.78. 16 merged, and together they pass
  that project's 385 tests. Two stopped with a question, two waited behind one of them, and
  five were risky cards, which that version still refused.
- Then the new version on three cards of the same project: two risky ones and one that
  needs one of them. All three were built, reviewed and left as pull requests, in 6.5
  minutes for $2.32, with a stand-in for GitHub.
- Checks: vitest 1236 passed, 3 skipped; the shell's 92 tests in the real app on Linux; types, lint, format
  and boundaries clean.
- Three draft PRs on top of it, which merge with each other in any order (combined: 1280
  tests pass): `claude/monorepo-links` (#149, a card in a workspace is checked against its
  own packages), `claude/stranger-wider` (#150, Firebase, and limits on codes, sign-up and
  messages) and `claude/looks-tried` (what the trial below turned up).
- The looks and website steps, tried with a real agent on a small made-up site: `/setup`
  added its 14 website lines; `/plan` drew three different looks, refused a bare "go", and
  wrote the picked one into `DESIGN.md`; three cards were built to it and merged in 188
  seconds for $1.47. Found and fixed: the installer left out the design skills, the CI file
  failed with no lockfile, and `/plan` wrote screenshot checks no builder can run.
- `claude/skills-used`, on top of `claude/looks-tried`: every card gets the skills of its
  discipline, and a redesign that is a recolor is refused (D-28). On the 25 cards of the
  earlier trial it names a fitting skill on all of them; before, 2 had one.
  - Tried on the same small site: "full design overhaul" and a booking form. Three looks
    that share 9 to 14% with the old page once colours are out; the home page, both teacher
    pages and the 404 rebuilt to the picked one; the form kept out all bad input tried, and
    was filled in and sent by keyboard. axe finds nothing on any page.
  - The run first refused the second redesign card wrongly: the first had already replaced
    the shared stylesheet. A redesign is now measured from the look its card was approved
    against, and that card then merged on a second run.
  - Checks: vitest 1331 passed, 3 skipped; types, lint, format and boundaries clean.
- UNTESTED: Windows for all of it; the scans on real GitHub; the stranger test on a real
  public site or a real Firebase project; a risky or stacked card on GitHub itself.

## Threads

- [open PRs] The five above. #145 to #147 stay open for reading.
- [waiting on owner] Packaging: Electron and Playwright out of the root install, a
  published `rachetari` command, one card store, the judge on `claude -p`.
- [waiting on owner] 34 merged branches on origin to delete: this session may not (HTTP
  403). `rachetari clean` finds the 17 that aren't `refit/*`, which it protects.
- [queued] Two items (once #149 and #150 are in) in `BACKLOG.md`, "Next up".

## Owner's open calls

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
- "Just go through and work on everything you've listed as unbuilt" (the list: risky
  cards, building on unmerged work, design directions, website checks, easier install,
  cleanup)

- "Do it, I'd like the skills to be included as a helper for the card building, because a
  main gripe was on "full design overhauls", instead of using impeccable, taste and emil
  kowalski, i'd just get a recolor and that irritates me greatly"
- "I need it applied to every discipline, like the security cards call security skills,
  accessibility call those skills, etc"

## Next move

Merge `claude/all-together`, then the four on top of it, then run `node install.mjs` in the checkout. Then give `/plan`
one real document and start the run.
