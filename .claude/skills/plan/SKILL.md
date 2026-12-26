---
name: plan
description: Turn a day document (days/<date>.md) into one plan page of sized cards for one approval, starting from a floorplan map of the repo when there is one. Use when the user types /plan.
disable-model-invocation: true
---

Plan the day. Do not edit code and do not start any card.

Day doc: $ARGUMENTS

0. Get a picture of the repo first, so the cards fit the code that is there. Run
   `node "${CLAUDE_SKILL_DIR}/plan.mjs" map`. It says what the floorplan plugin has drawn
   in `floorplan/` (which git ignores) and how many commits landed since:
   - `none`, in a repo with product code: if the floorplan plugin is installed, ask me
     once whether to build the map with `/floorplan`, and run it on my yes before going
     on. With nobody to answer, or no plugin, say so and plan from the code.
   - `stale`: refresh the map with `/floorplan` before going on. The refresh re-scans
     without AI calls; only new or changed parts get new descriptions.
   - `fresh`: use it as it is.
   - `blueprint`, or `none` in a repo with no code yet: if `floorplan/plan.json` exists
     (floorplan's draft of the parts from a product document), take its parts as the
     outline of the cards.
   With a map, `node floorplan/query.mjs overview` gives the parts and flows, and
   `node floorplan/query.mjs find <words>` and `path <a> <b>` name the files for each
   piece of work. Query before reading code. Never write floorplan's files yourself.

1. Read the day doc (if the argument is empty, the newest file in `days/`), then
   `DESIGN.md`, `CONSTRAINTS.md`, `CHECKLIST.md` and `BACKLOG.md`, and `rachetari.json`
   for `riskPaths`, `reviewBudget` and `deliver`. Read code only to name files, after the map. If
   the doc has no "Must" item or its sections are still placeholders, stop and say so.
   Then write, for the top of your reply in step 6, two or three sentences on what I want
   the day to achieve, in your own words. If you can't, the doc is unclear: say what is
   missing.
2. Split the outcome into cards, "Must" first. Each card has at most 10 files, at most 5
   criteria and about 300 lines or fewer, and every criterion has a check that can be
   run. The runner runs lint, typecheck and the tests on every card, so don't write a
   criterion that only says they pass; name what they don't cover, such as a build. The
   builder has no browser and starts no server of its own, so every check is a test or a
   command it can run, never a screenshot or a comparison by eye. What only an eye can
   judge isn't a criterion: list it for me in step 7. Before
   you fix a card's files, search the tests for ones that record the output it changes
   (snapshots, digests, golden files, exact counts) and put those in its files too: the
   runner stops a card that needs a file you left out. Prefer a vertical slice (migration,
   schema, route, component and their tests in one card) to a chain of cards that each
   touch one layer. Take "What done means" and "What not to touch" into the criteria and
   "Out of scope". Use "Decisions already made" instead of asking about them again. With a map,
   keep each card inside one part where you can; a card that crosses parts depends on
   the card that changes the flow between them, and its "Why" names the parts.
   The runner works on up to three cards at once, but never two that name the same file
   or folder. So name files, not folders, and give a file that many cards need to one
   early card.

   Plan the whole document in one go, however long it is: the run carries on through
   every approved card. The budget is my reading, so only cards that end in a pull request
   count (a risk path, or every card with `deliver: "pr"`), so keep risky files in as few
   cards as you can. A run refuses a card that changes `.claude/`, `CLAUDE.md`, `AGENTS.md`
   or `rachetari.json`, and stops one that needs a new package: tell me which those are. A must over the budget stays in
   the plan, approved with the rest, and the next run starts it.
3. Give each card an `Assumptions` list (or `none`), its dependencies, its priority
   (must, should, could) and an estimate of lines changed. List the questions that would
   change a card, each with a recommended answer, and put them all in one batch, not one
   at a time. For each card that adds something new (a tool, a dependency, an
   integration, a feature), name the measured problem it fixes: a finding, a failing
   check, a `BACKLOG.md` line, a number. When there is none, add the question "Keep
   <card>? It fixes no measured problem" with the recommended answer "drop", unless the
   doc marks it Must. Agreeing is not the default: say when an idea doesn't earn its
   place. Name at most three skills per card, and check each exists as
   `skills/<name>/SKILL.md` or `.claude/skills/<name>/SKILL.md`. For one that doesn't,
   add the question "Install <name> for <card>?" (recommended: yes, copied unchanged with
   its license from `~/.claude/kit-skills/`) or drop it from the card. The runner's
   preflight refuses a card whose skills are missing.
   Mark a card that adds or redesigns a screen `"ui": true` and name the repo's design
   skill on it (such as `ui/frontend-design`). The helper adds `DESIGN.md` beside it, and
   preflight refuses the card while that file has no look in it.

   Ideas: read the "## Ideas" section of `BACKLOG.md` and any `[idea]` line under
   "## Parked" (`/park --idea` writes them). Turn an idea into a card only when it fixes
   a measured problem or serves the day doc's outcome, and treat it like any other new
   thing in this step. In step 6, list each idea once: the card it became, "kept" (not
   this time), or "drop?" with one line of why. Do not edit `BACKLOG.md`.

4. Write the cards to `days/<date>-plan.json` (never `floorplan/plan.json`, which is
   floorplan's) and run the helper. It does the arithmetic, so don't
   do it by hand:
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" size <plan.json>`: fits the cards I read to
     the budget. It cuts could, then should, and any card that depends on a cut one, and
     lists what it cut. A must that does not fit is under `later`. It flags a card over
     the limits (split it), and under `byEye` a check no run can make (make it a test, or
     move it to step 7's list).
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" tier <plan.json>`: sets each card's risk tier
     from `riskPaths`: `needs-you` if any file matches, else `low`.
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" look`, only when a card that wasn't cut is
     `"ui": true`. On `missing` or `unfilled`, do "Choosing a look" below before `render`.
     Do it on `ready` too when the day document asks for a new or better look; otherwise
     the UI cards build to `DESIGN.md` as it is.
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" render <plan.json>`: writes the plan page.
   Shape of `plan.json`, budget, cards and questions: see the header of `plan.mjs`.
5. Write the page to `days/<date>-plan.md`. Write each kept and later card in format v2 (the
   helper's `renderCard`), and check it with `rachetari check-card <path>`; fix a card
   that has errors.
   Do not create branches: the runner does.
6. Show me the plan page, and say which map it was planned from: fresh, refreshed, a
   blueprint, or none. If it has questions, stop there and ask them together. When
   I answer, reply in the one-approval form: `go`, or `go except T-3; T-5: <answer>`.
   `node "${CLAUDE_SKILL_DIR}/plan.mjs" approve <plan.json> "<my reply>"` reads it.
   Only the approved cards may run.
7. On my approval, set the approved cards' `status:` to `ready`, write my answers into
   them, and delete no others. Then commit the day doc, the plan files and the cards on
   the integration branch (`rachetari.json` `integration`, default `develop`), and only
   those: `docs(plan): <date>, <n> cards`. A run reads the cards from that branch and
   won't start over uncommitted files. Never push it: the runner does. On another branch,
   don't switch; say that the cards have to reach the integration branch first.
   End with how to start: "Start a run" on the shell's Now, or `rachetari run` to see the
   plan and `rachetari run --go` to start it. Don't start it yourself. When a card changes
   a screen, add what to look at after the run: each page, at phone and desktop width, and
   what should be true of it.

## Choosing a look

Screens built without a look I picked come out bland, so I choose from real pages first.

- Read the repo's design skills as text (`skills/ui/`, else `~/.claude/kit-skills/ui/`).
  Open that second folder with the Read tool, starting at `~/.claude/kit-skills/INDEX.md`:
  shell commands may be refused outside the repo. Run no script or hook from them.
- Write three pages, `design/directions/1-<name>.html` to `3-<name>.html`. Each is one
  file that opens on its own, shows the day's main screen with this product's real words,
  and works on a phone. Make them differ in layout, type and density as well as colour. If
  two could be the same product with new paint, redo one.
- Add the question `{ "card": "look", "text": "Which look: 1 <name>, 2 <name>, 3 <name>,
  or a mix?", "recommended": "<one, and why>" }`, and give me the three paths with the plan
  page. I have to answer it in words: `approve` refuses a bare `go`. Never pick for me.
- Only when `approve` accepts my reply, write the pick into `DESIGN.md`: the idea in a
  sentence, colours by what they mean, type, spacing, shape, motion, what this look never
  does, and which page it came from, with the values that page uses. Commit it and
  `design/directions/` with the plan.
