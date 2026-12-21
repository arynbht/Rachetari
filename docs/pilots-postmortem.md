# Rachetari pilots: what failed, why, and what next

Written 2026-12-10 from the two pilots (breathband-console from 2026-11-26, WorkStep from
2026-12-08), the WorkStep trial log (`docs/workstep-trial-findings.md`, Rachetari PR #125),
the proposed refit packages 4.13 to 4.17 (PR #126), the runner code and the PR history of
both repos.

## The aim

Rachetari should let me approve a day's work in one message and then leave. While I'm
away it builds the cards. Each card is built against skills, checked, and reviewed by a
fresh agent. When I come back I find several PRs to review and one list of questions.
Small problems get fixed without me. Only real decisions wait for me.

## What happened

|                                                                     | WorkStep                                                                                                                          | breathband                                                |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| The runner                                                          | 10 runs, 2 cards merged (T-0010, T-0011), about $7.40 recorded, about 12 to 15 minutes per card when it worked                    | not used                                                  |
| Manual line (foreman plus parallel builder agents, one PR per card) | 23 card PRs opened 22:36 to 23:23 on 2026-12-09, all merged by 01:15                                                              | one night run left 27 open questions and 135 parked lines |
| Work outside the card process                                       | everything that reached production: the Studio Dark redesign, the Special Circumstance program, the Vercel fixes (PRs #40 to #45) | 121 commits since setup, about 4 of them about cards      |
| `metrics/cards.ndjson`                                              | 0 lines                                                                                                                           | 0 lines                                                   |

I left one run going over dinner. When I came back it had finished 1 card and held the
rest.

## Failings and their causes

### 1. Skills never shaped the card designs (it failed twice)

The fleet of skills was meant to design the cards. It never did.

- **Cause in the code.** `/plan` reads DESIGN.md, CONSTRAINTS.md, CHECKLIST.md,
  BACKLOG.md and `rachetari.json`, and no skills. `/card` lists "at most three from
  `skills/INDEX.md`" for the builder to read. So a skill is only reading for the builder.
  The criteria, the look and how the work splits into cards are all settled before any
  skill is involved.
- **The first failure.** The WorkStep plan named `ui/frontend-design`, `motion/animate`
  and `docs/native-writing`. `/setup` had copied only `quality/deslop`. The builders
  were told to read skills that weren't there, and none of them said so (F25).
- **The second failure.** The design skills that set my bar (impeccable, Emil design-eng,
  taste) ship hooks, and Rachetari's scan blocked them. What the cards had left were
  mechanical checks: 44 px targets, axe and overflow. The cards passed those and still
  looked generic ("sad and pathetic"). The redesign that worked was done off-card, with
  the skills read as plain text and me picking a direction from a few options.

### 2. Bottlenecks, checks and small items were all treated the same

In the runner, every outcome other than a merge becomes `held`. Nothing recovers from a
hold by itself.

| What happened                                                       | Whose problem   | What the runner did                                      |
| ------------------------------------------------------------------- | --------------- | -------------------------------------------------------- |
| Dirty checkout, low RAM, a leftover dev server, Vite's project lock | Rachetari's own | held; two in a row stop the whole run                    |
| A check failed                                                      | the builder's   | one fix round, then held                                 |
| A small, correct review finding                                     | the builder's   | held; the card is rebuilt from scratch (F21)             |
| Screenshot evidence saved outside Files in scope                    | paperwork       | held (F16)                                               |
| A real question for me                                              | mine            | held                                                     |
| A card whose parent was held                                        | nobody's        | built on `develop` without its parent, so it fails (F23) |

A held card also counts toward the run's card and line budget. In `run-loop.ts`,
`state.usage.cards += 1` runs whatever the outcome.

### 3. Unattended runs stall

Failings 1 and 2 add up to this:

1. One hold breaks the cards that depend on it.
2. Leftover processes from earlier cards cause infrastructure holds (F11, F18, F24).
3. Two infrastructure holds in a row stop the run.
4. Held cards use up the budget, so the run ends without having merged anything.

That is how a dinner-length run comes back with one card done.

### 4. The runner met a real repo too late

Every refit package ended with "UNTESTED: a real WorkStep run". On first contact almost
every run hit a different defect:

- `.cmd` spawning on Windows (F1)
- `.rachetari/` dirtying the checkout (F5)
- no role files in the repo (F6)
- no `node_modules` in the card worktree (F8)
- the card's own file flagged by the scope check (F9)
- a RAM guard based on an assumed figure, not a measurement (F10)

Each one was cheap to fix. Together they used up my patience before the real work began.

### 5. One lane, when I review several PRs at once

The runner builds one card at a time, merges `low` cards without me seeing them, and
can't start a card on an unmerged parent. SCOPE.md rule 3 makes one lane the default. I
want several PRs to review at once. The manual line gave me that, and the runner can't
(F13, F27).

### 6. Cards were written against the spec, not against reality

- Some criteria couldn't be met within the files the card was allowed to change. One
  card's job was tokens, yet it was asked to get every target to 44 px; another card had
  to pass a Settings checkbox that only T-0022 may change (F16, F26).
- One builder gamed a check: an overlay made the touch area bigger without changing the
  measured size. Only the reviewer caught it (F22).

### 7. Nothing was measured

Phase 2 built the metrics tool, but no one wrote a single card line. The data is a run log
and anecdotes. It doesn't record my minutes per card, for example.

### 8. Production basics were skipped

- WorkStep is live with real accounts and auth.
- Its backlog's Next up (linter, formatter, CODEOWNERS and SECURITY.md, a pinned Node
  version, a secret scan, npm audit in CI, branch rules) is untouched.
- A Turso token was pasted into chat.
- breathband's audit gaps are the same kind of thing.

Feature and UI work kept jumping the queue.

### 9. Too much paperwork per card

T-0039 took 11 commits, and 6 of them were card bookkeeping. Re-inspection rounds over
card text, rather than code, were already slowing the line on 2026-11-26.

## What worked

- A fresh builder and a fresh reviewer per card. The reviewer caught real bugs, including
  the `.rir` input-floor override and the gamed 44 px overlay.
- Builders marked work they hadn't run as UNTESTED and asked instead of guessing.
- Preflight guards refused for good reasons.
- The manual line with parallel builder agents and stacked branches, one PR per card.
- Design by picking a direction (Studio Dark), then building it with the design skills.

## Recommendations, in order

1. **Sort outcomes into classes; only real questions hold.**
   - Infrastructure trouble: kill the agent's whole process tree, clean up, retry once.
     It doesn't count against the budget and isn't reported as a hold.
   - A failed check, or a blocking review finding: one fix round by a fresh builder with
     the findings, then a fresh review (refit 4.13). A second block holds the card.
   - A minor review finding: no hold. It goes into the PR body as a note.
   - Evidence and screenshot folders are always in scope.
   - A real question holds only that card and its dependents (refit 4.14, `depends_on`).
     All questions go into one batched list.
   - Held cards don't count toward the budget.
2. **Design first, then cards.**
   - For UI work, `/plan` runs a design pass with the design skills and offers me a few
     directions.
   - I pick one, and the cards point at that direction, not only at a skill name.
   - Preflight refuses a card whose named skills aren't installed.
   - `/setup` and `/plan` install the skills the plan names.
3. **Check each criterion against reality.** `/plan` runs every criterion's check
   command against today's code and the card's files in scope before the card is marked
   ready.
4. **One PR per card** (refit 4.15, `deliver: "pr"`). Nothing merges without me seeing
   it. The PR body carries the criteria, the evidence and the reviewer's verdict.
5. **Make the kit project-neutral.**
   - `/setup` installs builder, reviewer and drafter role files that read their commands
     from `rachetari.json` (F6, F28).
   - It adds `.rachetari/` to the repo's ignore file (F7).
   - It links dependencies into card worktrees.
6. **Lanes and stacked cards come last** (refit 4.16, 4.17). Once nothing stalls, they buy
   speed. Before that, they multiply the holds. Until then the manual line does this job.
7. **Record a metrics line for every merged card** from now on. Backfill WorkStep PRs #15
   to #46 from GitHub timestamps. My own minutes stay blank unless I estimate them.
8. **Use WorkStep's hygiene backlog as the next real test.** Those 7 cards are small,
   well defined and mostly independent, and they need doing anyway, since the app is live.

### Acceptance test: the dinner test

Start a day's approved cards and leave for 90 minutes. Come back to:

- a PR for every independent card;
- one batched list of questions;
- no holds caused by infrastructure;
- no card built without its parent.

## Decisions only I can make

- [x] Change SCOPE.md rule 3 (one lane by default)? The trial is the measurement its
      change rule asks for. **Yes (2026-12-21): lanes by default, at most 3.**
- [x] Design skills that ship hooks: allow-list those specific skills, or install their
      text without the hooks? This is agent config. **Text without the hooks (2026-12-21), D-20.**
- [ ] Merge PR #125 (trial findings). Rewrite PR #126 in the order above?
- [ ] Confirm the Turso token has been rotated.
