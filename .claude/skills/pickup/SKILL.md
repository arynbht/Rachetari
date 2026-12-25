---
name: pickup
description: Start a session from the last resume point, on any machine. Reads the card on a card branch, or NOW.md in a session without a card, checks what it claims against git and the PRs, and starts at the next move. Use when the user types /pickup, or at the start of a session that continues earlier work.
disable-model-invocation: true
---

Pick up where the last session stopped. Redo nothing that is already done.

Note from me: $ARGUMENTS

1. Run `git fetch --prune`. If that fails, say so: you may be reading a stale resume
   point.
2. Find the resume point.
   - On a card branch (`card/<id>`), or when my note names a card: the card is the resume
     point. Run the branch check below, then follow rule 1 of "How work is done here" in
     `CLAUDE.md` and stop reading this skill.
   - Otherwise run `node ${CLAUDE_SKILL_DIR}/latest-now.mjs`. It lists the branches whose
     `NOW.md` changed, newest first. Take the newest, unless my note names a branch. If it
     isn't the current branch, check it out (fast-forward only) before you go on. If no
     branch has a `NOW.md`, say so and ask me what to work on.

   Branch check, once you are on the branch you will work on: run
   `node "${CLAUDE_SKILL_DIR}/branch-age.mjs"`. Exit 1 means it printed a `WARNING` line:
   the branch is more than a day old or about 10 commits ahead of the integration branch,
   with no open PR. Tell me that line first, word for word, and suggest a draft PR before
   more work goes on the branch. Exit 2 or a missing script: say the check didn't run, and
   why. Neither stops the pickup.
3. Read `NOW.md` in full. Read only the files it points to, and only when the next move
   needs them.
4. Check each claim against the real state before you build on it:
   - `[open PR #N]`: the PR is still open (`gh api repos/{owner}/{repo}/pulls/N`).
   - `[merged #N]`: it merged.
   - `[in flight <branch>]`: the branch exists, and its last commit is the one the note
     describes.
   - A check the note says passed: run it again if the next move depends on it. A note
     saying "tests pass" is not proof.

   A claim that doesn't hold gets fixed in `NOW.md` now, with what you found.
5. Tell me, in this order:
   - the branch check's `WARNING` line, if it printed one;
   - where the last session stopped (branch, last commit, date);
   - what you inherited and checked, and anything you found wrong;
   - the owner's open calls from `NOW.md`, word for word;
   - the next move, and that you are starting it.
6. Start the next move. If it is one of my open calls, ask me that question first.
