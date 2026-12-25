---
name: handoff
description: Save the session's state and push it so another machine can pick it up. With a card, the card holds the state; without one, NOW.md does. Use when the user types /handoff, or before ending a session with unfinished work.
disable-model-invocation: true
---

Hand this session off. Change no product code in this step.

Note from me: $ARGUMENTS

On a card branch (`card/<id>`), follow "With a card". Anywhere else (refit work, planning,
a session with no card), follow "Without a card".

## With a card

1. In `CARD.md`, rewrite "Next step" so someone with no memory of this session can start
   from it: what was just done, what to do next, and the exact command or file to begin
   with. Add anything decided to "Decisions" and anything unresolved to "Questions for me".
2. Under "Evidence", note anything that is half-done or failing right now, with the
   failing output. Do not tidy it up to look finished.
3. Set `held_by:` to `nobody` (a v1 card: its `Held by:` line).
4. Commit everything on the card's branch, including unfinished work, with a message
   starting `wip(handoff):`. Push the branch. If the push fails, say so and stop; the
   handoff has not happened.
5. Parked lines travel in this card's `CARD.md` under "Parked". Whoever merges the PR
   appends them to `BACKLOG.md` on the integration branch (`develop` or its like; the
   default branch when there is none). Do not push to the integration branch or the
   default branch.
6. Run the branch check (below). Tell me its `WARNING` line if it printed one, then the
   branch name and the "Next step" line. On the other machine: `git fetch`, check out
   the branch, start a session.

List anything that will not travel: untracked files that are git-ignored, local env
files, running servers, and installed dependencies.

Card branches never edit `NOW.md`: lanes run cards side by side, and the card holds its own
state.

## Without a card

1. Rewrite `NOW.md` at the repo root (create it if missing). Rewrite it; don't append.
   History lives in git and `DECISIONS.md`. Keep it to about one screen, with these
   sections in this order:
   - `# Now`, then one line: when, which machine or session, which branch.
   - `## Capsule`: at most 5 bullets on what this work is and where it stands, including
     what was checked and what is UNTESTED.
   - `## Threads`: every open thread on one line, tagged with exactly one of
     `[merged #N]`, `[open PR #N]`, `[in flight <branch>]`, `[verified, uncommitted]`,
     `[reverted #N]`, `[planned, not started]`.
   - `## Owner's open calls`: each decision waiting on me, as a question I can answer
     from the line alone.
   - `## Owner's rulings this session, word for word`: my own sentences, quoted, for
     each decision I made in chat. A summary is not a ruling.
   - `## Next move`: the single next action and the file or command to begin with.
2. Anything decided goes in `DECISIONS.md` or `docs/open-questions.md` too, with my words
   quoted.
3. Commit everything on the current branch, unfinished work included, with a message
   starting `wip(handoff):`. Push the branch. If the push fails, say so and stop: nothing
   reached the other machines, and the handoff has not happened.
4. Run the branch check (below). Tell me its `WARNING` line if it printed one, then the
   branch name and the "Next move" line. On the other machine: start a session and type
   `/pickup`.

List anything that will not travel, as above.

## Branch check

After the push, run `node "${CLAUDE_SKILL_DIR}/../pickup/branch-age.mjs"` (the helper
ships with `/pickup`). Exit 1 means it printed a `WARNING` line: the branch is more than
a day old or about 10 commits ahead of the integration branch (`rachetari.json`
`integration`, else `develop`, else the default branch), with no open PR. Pass the line
on word for word and suggest opening a draft PR now, so the work merges small. Exit 2 or
a missing script: say the check didn't run, and why. The check never undoes or blocks
the handoff.
