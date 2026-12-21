# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-21, cloud session, branch `claude/hopeful-lovelace-mqxzmi`.

## Capsule

- `main` stops at PR #97 and `develop` at #124. Everything since is on this branch:
  #125, #127 and #128 merged in, #126's packages, refit 4.15 (PR mode) and 4.18 (judge at
  the end), the refined pstack list, the Rivetari rename (D-22), the runner's own role
  files (D-23) and the config decisions (D-24). One PR takes it all to `develop`.
- A four-reviewer pass found 20 flaws: `docs/review-2026-12-21.md`. The top three are
  runner bugs that block a real run with more cards than the cap.
- Checks on 2026-12-21: typecheck, lint, prettier and boundaries pass; the whole vitest
  suite passes (see the PR). Desktop e2e and a real `rachetari run` are UNTESTED.
- Pushing works for this session's branch only; tags and other branches get HTTP 403,
  so the remote cleanup is the owner's to run.

## Threads

- [open PR #125] WorkStep trial findings (contained in this branch's PR).
- [open PR #127] Pilots postmortem (contained in this branch's PR).
- [open PR #128] Dinner-test PR 1, runner outcome classes (contained in this branch's PR).
- [in flight claude/hopeful-lovelace-mqxzmi] Everything above; PR against `develop`.
- [planned, not started] Review flaws 1 to 3 plus a real-git test, then the first real
  run (`docs/review-2026-12-21.md`, "Recommended order").
- [planned, not started] One card format (v2) across `/card`, the desktop and `/done`.
- [planned, not started] Refit 4.16 lanes, 4.17 stacked cards, 4.19 to 4.23.
- [planned, not started] Comment sweeps, one package each, starting with engine.
- [planned, not started] Remote cleanup: archive tags, then delete 25 branches.

## Owner's open calls

- Mark the PR ready and merge it into `develop`? Your settings deny both to sessions.
- Fix review flaws 1 to 3 next, which changes the test that asserts flaw 1?
- Archive the history files and the manual line's agents (`docs/archive/`)?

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

## Next move

Merge the PR into `develop`. Then fix review flaws 1 to 3 on a new branch from
`develop`, starting at `packages/runner/src/loop/run-loop.ts` `judgeAtEnd`.
