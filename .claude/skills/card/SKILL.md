---
name: card
description: Draft CARD.md for one piece of work from a request, a spec section or the top of BACKLOG.md. Use when the user types /card.
disable-model-invocation: true
---

Draft a card. Do not edit any code in this session step.

Request: $ARGUMENTS

1. If `CARD.md` exists and its status isn't `done`, stop and say which card is open.
2. If the request is empty, take the top line of "Next up" in `BACKLOG.md`.
3. Read only what you need to name the files: the request, the spec section it cites, and
   the files it would touch.
4. Ask me one question at a time until every acceptance criterion has a check that can be
   run or looked at. Stop asking as soon as that's true.
5. Fetch, pick the next id not used by any `card/*` branch or file in `cards/`, create
   branch `card/<id>` from the integration branch (`develop` or its like; the default
   branch when there is none) and push it at once. If the push is refused because the
   branch exists, take the next id and try again.
   Write `CARD.md` on that branch from the template in `cards/TEMPLATE.md`: fill the
   frontmatter (`id`, `branch`, `created`, `source`, and `risk`: `needs-you` when it
   touches a risk path, else `low`), and list what the card takes as given under
   "Assumptions" (`- none` when nothing). Fill
   "Out of scope" with the two or three adjacent things most likely to tempt a session.
   For "Skills", run `node <plan skill>/skills.mjs pick CARD.md` (`<plan skill>` is
   `.claude/skills/plan`, or `~/.claude/skills/plan`). It prints up to three that fit the
   card's files and words. Put in those that do, then run it with `add` in place of `pick`:
   it copies them into the repo's `skills/`. Commit that with the card.
   When the request is a redesign or an overhaul of a screen, stop and say to use `/plan`,
   which shows me three designs to pick from first.
6. A card may be a vertical slice (a migration, schema, route, component and their
   tests). If the work needs more than about ten files, five criteria or 300 lines,
   propose splitting it and put the remainder in "Next up".
7. Leave `status: draft` and `held_by: nobody`, commit and push the card, and
   show it to me. I change it to `ready`.
