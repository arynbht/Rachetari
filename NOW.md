# Now

The present state of Rachetari, for whoever picks up next on any machine. Rewrite it;
don't append. History lives in git and `DECISIONS.md`. See `docs/pstack-lessons.md` §1.

Last written: 2026-12-21, cloud session, branch `claude/hopeful-lovelace-mqxzmi`.

## Capsule

- `main` stops at PR #97. The real work since then is on `develop` and in open PRs
  #125, #127 and #128. This branch is `main` with #125 to #128 merged in, plus:
  - the owner decisions and the postmortem's runner fixes;
  - refit 4.15 (PR mode) and 4.18 (judge at the end of a run);
  - packages 4.19 to 4.23 written;
  - every item on the refined pstack list (`docs/pstack-lessons.md` §3).
- The pstack work: `NOW.md` with `/pickup`, a drift test for the repo's own commands,
  the rule table with hook enforcement, `/no-comments` and a runner comment sweep,
  reviewer and builder role rules, `unslop`, `/plan` goal and skill install, a glossary,
  and `questions.md` that leads with what waits on you.
- Checks on 2026-12-21, after the last commit: typecheck passes, eslint and prettier
  are clean, and the whole vitest suite gives 97 files, 760 passed, 3 skipped.
  Desktop e2e was not run (UNTESTED). A real `rachetari run` with the end-of-run judge
  has never been done (UNTESTED).
- Pushing works for this session's branch only. Tags and other branches get HTTP 403
  from the session's git proxy, so the remote cleanup is the owner's to run.

## Threads

- [open PR #125] WorkStep trial findings.
- [open PR #127] Pilots postmortem.
- [open PR #128] Dinner-test PR 1, runner outcome classes.
- [in flight claude/hopeful-lovelace-mqxzmi] Everything above, pushed; no PR opened.
- [planned, not started] Comment sweeps, one package each: engine (19% comments),
  runtime, card, cli, desktop. Run `/no-comments packages/<name>/src`.
- [planned, not started] Refit 4.19 to 4.23 (records, `rachetari status`, queue and
  workers, Open Design trial, SEO and Coolify checklist lines).
- [planned, not started] Remote cleanup: push the `archive/*` tags, then delete 7
  superseded and 18 merged branches (list in BACKLOG.md, Parked). The tags exist only
  in the cloud container and in the bundle sent earlier.

## Owner's open calls

- Open a draft PR for `claude/hopeful-lovelace-mqxzmi` against `develop`?
- The Rivetari rename that's left is all contract (package names, the `rivetari` bin,
  `.rivetari/` paths, PR-comment markers, `refs/rivetari/*`). Rename as one package that
  still reads the old markers, or keep them?
- This repo's `.claude/agents/builder.md` is the manual line's, and there is no
  `reviewer.md`. Rename the manual line's files, or give the runner its own role path?
- Keep the lint, test and format config changes: worktree ignores, eslint
  `reportUnusedDisableDirectives`, the hook test include, the `.prettierignore` lines?
- Has the Turso token pasted in chat on 2026-12-09 been rotated?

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

## Next move

The owner runs the remote cleanup and answers the open calls. With no answer, sweep the
engine package next: `/no-comments packages/engine/src`.
