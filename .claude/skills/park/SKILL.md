---
name: park
description: Append one line to the Parked section of the current CARD.md without acting on it, or with --idea, to the Ideas inbox that /plan reads. Use when the user types /park, or when you notice something outside the current card.
disable-model-invocation: true
---

Park this, then go back to the card: $ARGUMENTS

If it starts with `--idea`, follow "`/park --idea <text>`" below instead of steps 1 to 4.

1. Append one line under "## Parked" in the current `CARD.md`:
   `- <today> [product|tool|checklist] <what> · seen on <card id> · <file or command>`
2. Pick the tag: `tool` for Rachetari, the shell or CI; `checklist` for something that
   should always be true of this repo; `product` for everything else.
3. Commit the line on its own, with only `CARD.md` in the commit:
   `git commit -m "chore(park): <what>" -- CARD.md`. Do not push. Never edit
   `BACKLOG.md` from a card branch. On the default or integration branch with no
   card, fall back to `BACKLOG.md` under "Parked", and leave the line uncommitted
   and say so.
4. Change nothing else. Do not investigate or fix it. Say the line you added in one
   sentence and continue the card from its "Next step".

## `/park --idea <text>`

An idea is a new tool, repo, feature or pattern worth a look later, not a problem seen
in the work. It waits for `/plan`, which reads the ideas when it plans and turns the
ones that earn it into cards, so it costs this session one line and no reading.

- With no card: append `- <today> [idea] <text> · <link or where seen>` under
  "## Ideas" in `BACKLOG.md`. If that heading is missing, add it at the end of the
  file. Leave the line uncommitted and say so, as in step 3.
- On a card branch, `BACKLOG.md` stays untouched: append the same line, tagged `[idea]`,
  under "## Parked" in `CARD.md` and commit it as in step 3. The merger appends it to
  `BACKLOG.md` with the other parked lines, and `/plan` reads `[idea]` lines there too.
- Do not open the link, try the tool or weigh the idea now. Say the line you added and
  go back to the work.
