## How work is done here

1. **Pull, then read `CARD.md`.** Fetch and fast-forward the card's branch first. The card
   is the whole job for this session. If there is no card, its status is `draft`, or
   `held_by:` names another machine, stop and say so, unless the owner asked for work
   without a card (refit, planning). That work starts with `/pickup`, which reads
   `NOW.md`. Otherwise set `held_by:` to this machine's hostname and `status:` to
   `in progress`, push, and start from the "Next step" line. (A v1 card has `Status:`
   and `Held by:` lines instead.)
2. **Edit only the card's "Files in scope".** If the work needs another file, stop and ask,
   naming the file and why.
   Read the skills the card names under "Skills" from `skills/`, and no others.
   Before writing code, read `CONSTRAINTS.md` when the repo has one, and follow its
   "Structure" and "Slop" sections.
3. **Park everything else.** Anything you notice that isn't the card (a bug, a refactor, a
   missing test, a tool problem) gets one line under "Parked" in the card's `CARD.md`
   (never edit `BACKLOG.md`; the merger appends it there), then you carry on with the
   card. Do not fix it, even if it's small.
4. **Stop and ask before:** adding a dependency; changing a schema, contract or public
   type; touching auth or billing; deleting or skipping a test, or changing one the
   requested behaviour doesn't need; changing lint, CI or agent config; or when a
   criterion looks wrong or impossible. Write the question under "Questions for me" in
   the card and stop. A file on a risk path that the card's Files in scope name
   (a migration with its schema change, auth, personal data, CI) is not a stop: the owner
   approved it with the card. Write it and name it in the draft PR body for the owner.
   Adding a dependency and changing agent config always are. A test the change has to change is changed, and
   named with why in the commit message.
5. **Done means shown.** Tick a criterion only after running its check, and paste the
   command and result under "Evidence". Run tests, lint and typecheck. Anything you did
   not run is marked UNTESTED.
6. **Leave a resume point.** Before the session ends, rewrite the card's "Next step",
   append any decision to "Decisions", then commit and push the card's branch. Unpushed
   work doesn't exist for the other machine. Use `/handoff` to release the card. Without a card, `/handoff` rewrites `NOW.md`.
7. **Never merge, never push to the integration branch or the default branch.** The
   integration branch is `develop` (or its like) when the repo has one, else the default
   branch. Cut the card's branch from it and open a draft PR against it. The one
   exception is `rachetari run`: it merges low-risk cards into the integration branch and
   pushes it. A session never does.
8. **Tool problems are not this session's work.** If a tool (Rachetari, the shell, CI) gets
   in the way, work around it, park it with `[tool]`, and continue.

Commands: `/card <request>` drafts a card, `/park <note>` parks a line, `/done` runs the
done check, `/handoff` saves and releases the card (or `NOW.md`) for another machine, and
`/pickup` starts from the last resume point on any machine. `/no-comments <files>` sweeps
out comments that narrate or excuse code.

## Work without a card (this repo only)

Refit and planning work the owner asks for follows "How work is done here", with these
changes. It replaces the old session prompt in `docs/refit-plan.md` §1.

- Start with `/pickup`. The resume point is `NOW.md`, not a card, and `/handoff` rewrites it.
- Branch from `origin/develop`, one piece of work per branch, one draft PR into `develop`.
  The owner marks it ready and merges it. (The runner opens its PRs ready, because it has
  reviewed them and CI runs only on ready PRs; a session's PR is always a draft.)
- The owner's request is the scope. Anything outside it gets one line under "Parked" in
  `BACKLOG.md` (append only; never edit "Next up"), not in the PR body.
- The stop-and-ask list still applies. A test the requested change has to change is named,
  with why, in the commit message.
- Evidence (commands and results) goes in the commit messages and the PR body.
- No bookkeeping commits: no `metrics/refit.ndjson` line (the owner, 2026-12-21: metrics
  are written on merge instead).
