# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-21, cloud session, branch `claude/hopeful-lovelace-mqxzmi`.

## Capsule

- `main` stops at PR #97 and `develop` at #124. Everything since is on this branch, in
  draft PR #129 against `develop`: #125, #127, #128, #126's packages, refit 4.15 and
  4.18, the pstack list, the rename (D-22), role files (D-23), config (D-24), the
  four-reviewer review, and fixes for review steps 1 to 7.
- What's left of the review: step 7's parked refactors, and step 8 (fast lane, 4.19 metrics, `rachetari status`). See the status at the end of
  `docs/review-2026-12-21.md`.
- Checks on 2026-12-21: `pnpm check` passes (107 test files, 788 passed, 3 skipped;
  coverage 61% lines, 87% branches, 86% functions). Desktop e2e and a real
  `rachetari run` are UNTESTED.
- Pushing works for this session's branch only; tags and other branches get HTTP 403,
  so the remote cleanup is the owner's to run.

## Threads

- [open PR #129] This branch, against `develop` (draft). Contains #125, #127 and #128.
- [done] Shell extras dropped (live dev shell, Mermaid, Settings page); the Map tab
  stays as the floorplan view and the theme is a sidebar button (D-25).
- [done] `/plan` starts from a floorplan map: `plan.mjs map`, then build, refresh or use
  it (D-25). UNTESTED with a real map: the plugin isn't installed in the cloud session.
- [waiting on owner] Create `staging` from `main`: sessions can't (proxy and hook).
- [planned, not started] Review step 8: fast lane, 4.19 metrics, `rachetari status`.
- [planned, not started] Refit 4.16 lanes, 4.17 stacked cards, 4.20 to 4.23.
- [planned, not started] Comment sweeps, one package each, starting with engine.
- [planned, not started] Remote cleanup: archive tags, then delete 25 branches.

## Owner's open calls

- Mark PR #129 ready and merge it into `develop`? Your settings deny both to sessions.
- Run `git push origin origin/main:refs/heads/staging` to create `staging`, and add it to
  the ruleset that blocks deleting and force-pushing.
- Try `/plan` on an in-progress repo with the floorplan plugin installed.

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

## Next move

Merge PR #129 into `develop`, then do the first real `rachetari run` on a small approved
card. After that, review step 8 on a new branch from `develop`, starting with 4.19
metrics (`metrics/cards.ndjson`), which `rachetari status` and the fast lane read.
