# Project memory across machines, and what to take from pstack

Written 2026-12-21. Source read: `michael-denyer/pstack-claude` at its main branch (the
Claude Code port of Lauren Tan's pstack, MIT): 74 skills (25 of them principles), 22
playbooks, 4 agents. Install: `/plugin marketplace add michael-denyer/pstack-claude`. §2
lists all of it, §3 is the ordered work list for this repo. This note takes ideas and
short text, not the plugin.

## 1. Owning project memory without Claude's memory

**The problem.** Claude's memory and session transcripts live in `~/.claude` on one
machine, and a cloud session's container is thrown away. Four machines means four
separate memories, and a cloud session has none.

**The rule that already fixes it.** SCOPE.md: "Everything the kit knows is a file in the
repo, so git is the transport." It works where it is used: a card's `CARD.md` "Next step"
plus `/handoff` survives a machine change. It fails in two places:

1. **Sessions without a card.** Refit work and planning chats (like the 2026-12-21
   session) leave their state in the chat. When the chat ends, the owner's rulings and
   the reasoning behind them are gone unless someone copied them into a doc.
2. **Work that is never pushed.** Unpushed commits don't exist for the other machines.
   The 2026-12-21 session hit this: GitHub refused the push (the app was not connected),
   so a day of work sat in one container.

pstack has the same need and solves it locally: `resume.mjs` writes checkpoints under
`.git/pstack/resume/`. Its own docs say this "does not survive deleting or recloning the
repository". It is fine for one laptop and wrong for four machines. Don't copy the store.
Copy the shape of the note.

**What to do (small, all files in git):**

| Piece                        | What it holds                                                                                                                                         | Who writes it                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `NOW.md` at the repo root    | One screen at most: a capsule (5 bullets), every open thread with one status tag, the next move, and the owner's open calls. Rewritten, not appended. | The last session before it stops (`/handoff`, extended to sessions without a card) |
| `docs/log/decisions.tsv`     | Append-only, one row per decision: `ts`, `phase`, `decision`, `why`, `evidence` (sha, PR, `file:line`), `result`.                                     | Any session, when it makes a call                                                  |
| Owner rulings, word for word | The owner's own words, with date and where they were said, next to the agent's reading of them. A summary is not a ruling.                            | Whoever records the decision (`open-questions.md`, `DECISIONS.md`)                 |
| `/pickup`                    | Read `NOW.md`, check it against `git log`, open PRs and branches, report what was inherited versus redone, then start at the next move.               | First thing in a new session on any machine                                        |

Status tags for threads (taken from pstack's `recall`): `[merged #N]`, `[open PR #N]`,
`[in flight <branch>]`, `[verified, uncommitted]`, `[reverted #N]`,
`[planned, not started]`. A thread with no tag is not done.

Rules that make it hold:

- **The session isn't over until the push succeeds.** If the push fails, the handoff
  failed. Say so, because nothing reached the other machines. (`/handoff` already says
  this for cards.)
- **Rewrite `NOW.md`, don't grow it.** History goes in the TSV and git. `NOW.md` is only
  the present. Once it passes a screen, cut detail before cutting threads.
- **Verify what you inherit.** `/pickup` checks each claim in `NOW.md` against the real
  state (`git`, the PR, a test run) before building on it. A note saying "tests pass" is
  not proof (pstack: _prove-it-works_).
- **Keep it in the repo, not in `~/.claude`.** Claude memory can still hold personal
  habits that apply to every project. Project facts go in the repo.

`NOW.md` (this commit) is the first one, written by hand for the 2026-12-21 session.
Wiring it into `CLAUDE.md`, `/handoff` and a new `/pickup` skill is agent config. That
change waits for the owner's yes (CLAUDE.md rule 4).

## 2. Everything in pstack, and whether it helps

Read 2026-12-21 from `michael-denyer/pstack-claude`: 74 skills (25 of them principles),
22 playbooks, 4 agents, and the repo's own tooling. "Helps" means it helps a solo
developer working with Claude Code, whatever the project. "Here" says how it stands in
Rachetari: **take** (in §3), **have** (Rachetari already does it), **later** (with a
planned package), or **no**.

### Code quality and review

| Item                                               | What it does                                                                                                                                                                                                                                                                             | Helps       | Here                                                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------- |
| `no-comments` + `comment-sicko` agent              | A fresh agent deletes narration, banners, dead code and excuse comments. It keeps license headers, rules set by a dependency or platform, public API docs and issue links. It flags a suppression that hides a real bug. Excuse comments get a `MUST KILL` mark on the code they excuse. | yes         | take (§3, 4)                                                                                            |
| `deslop`                                           | Removes AI slop from a diff: extra comments, odd defensive checks, `any` casts, deep nesting.                                                                                                                                                                                            | yes         | have (`skills/quality/deslop`)                                                                          |
| `unslop`                                           | 33 numbered rules for AI-free prose (no em dashes, no "leverage", one hedge at most).                                                                                                                                                                                                    | yes         | take (§3, 9)                                                                                            |
| `thermo-nuclear-code-quality-review`               | Strict structure review: no file over 1,000 lines, no stray conditionals, no pass-through wrappers.                                                                                                                                                                                      | yes         | have (lint: 500 lines, complexity 20); its "no stray conditionals" goes in the reviewer role (§3, 6)    |
| `thermo-nuclear-review`, `thermos`                 | Deep bug and security audit, and both reviews in parallel.                                                                                                                                                                                                                               | yes, costly | no (one reviewer per card; parallel reviewers break the memory limits)                                  |
| `interrogate`                                      | Several models try to break a change.                                                                                                                                                                                                                                                    | yes, costly | no                                                                                                      |
| `blast-radius`                                     | Finds what a change breaks elsewhere, and proves the one fact it's safe because of by running code.                                                                                                                                                                                      | yes         | take as a reviewer rule (§3, 6)                                                                         |
| `typescript-best-practices`                        | Unions over optional-field bags, brands, no `as`, `never` exhaustiveness, parse at the boundary.                                                                                                                                                                                         | yes         | have (strict TS, 1 `any` in source); exhaustiveness lint needs type-aware lint, later                   |
| `make-pr-easy-to-review`                           | Regroups commits and rewrites the PR body; checks the tree is unchanged after a history rewrite.                                                                                                                                                                                         | yes         | later (the runner writes PR bodies)                                                                     |
| `get-pr-comments`, `fix-ci`, `fix-merge-conflicts` | Summarise review comments; fix failing checks one at a time; resolve conflicts and rebuild.                                                                                                                                                                                              | yes         | no (Claude Code's own PR tools cover them)                                                              |
| `babysit`                                          | Drives an open PR to mergeable.                                                                                                                                                                                                                                                          | yes         | no (the runner owns its PRs; you merge)                                                                 |
| `bugbot-triage` reference                          | Each bot comment is fix, dismiss (with a reason) or ask. Learned skip patterns are kept with a confidence.                                                                                                                                                                               | yes         | take as a reviewer rule (§3, 6)                                                                         |
| `tdd`                                              | Failing test first, and quote the failure itself, not the assertion line. Skip the test when it would be bad.                                                                                                                                                                            | yes         | have (`testing/test-driven-development`); the "quote the failure" rule goes in the builder role (§3, 7) |

### Planning and understanding

| Item                                                       | What it does                                                                                       | Helps       | Here                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------- |
| `architect`                                                | Sketch two shapes (types, signatures, modules) before code; pick the one with one owner per state. | yes         | have (`/plan`, `spec-driven-development`)                  |
| `arena`, `swarm`                                           | N parallel attempts merged; N parallel workers.                                                    | yes, costly | no                                                         |
| `how`, `why`, `teach`                                      | Code walkthrough; design history with citations; both woven into an explanation.                   | yes         | no (floorplan answers "how"; `DECISIONS.md` answers "why") |
| `figure-it-out`                                            | An auditable plan for big migrations, with a hypothesis loop.                                      | yes         | no (the refit plan does this)                              |
| `in-your-own-words`                                        | Restate the user's goal before acting.                                                             | yes         | take into `/plan` (§3, 10)                                 |
| `sharpen`, `reframe`                                       | Make a task deeper, not bigger; teach the expert words for it.                                     | some        | no (personal commands; install user-level if wanted)       |
| `bro`                                                      | Say the last message plainly.                                                                      | some        | no                                                         |
| `benchmark-checklist`, `explain-the-number`                | Vet a measurement before reporting it.                                                             | yes         | later (with metrics, 4.19)                                 |
| `create-verification-skill`, `maintain-verification-skill` | Generate a skill that drives your app like a user, with a feature map, and keep it current.        | yes         | later (a kit package for web repos)                        |
| `create-formal-verification-skill`, `statechart`           | TLA+ or Lean proofs of the riskiest property.                                                      | niche       | no                                                         |

### Memory and handoffs

| Item                                       | What it does                                                                                            | Helps             | Here                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------ |
| `pause-safely`, `session-pickup` playbooks | Stop at a safe point and leave a note a cold start can resume from; on pickup, verify and redo nothing. | yes               | take (§3, 1)                                           |
| `resume.mjs` storage                       | Resume notes under `.git/`, so they stay on one machine.                                                | no for 4 machines | no (use `NOW.md` in git)                               |
| `recall`                                   | Rebuilds recent context from chats and the shared record; status tags per thread.                       | yes               | take the tags (§3, 1)                                  |
| `ketchup`                                  | Catch-up that opens with what waits on you; each item has a pick, evidence and risk.                    | yes               | take for run reports (§3, 8)                           |
| `show-me-your-work`                        | Append-only decision log, evidence as pointers.                                                         | yes               | have, in part (`DECISIONS.md`); runner records in 4.19 |
| `reflect`                                  | Mine a session for lessons and route each to a skill edit.                                              | yes               | later (run it by hand at session end)                  |
| `automate-me`                              | Turn your habits into a personal `-mode` skill.                                                         | yes               | no (user-level, outside the repo)                      |
| `what-did-i-get-done`                      | Summary of your commits over a date range.                                                              | yes               | no (`git log`; `rachetari status` later)               |

### Making rules stick

| Item                                            | What it does                                                                                                                            | Helps | Here                                              |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------- |
| `correct`                                       | Find mistakes agents repeat and make each impossible: architecture, then types, then a lint, then a test, docs last. Keep a rule table. | yes   | take (§3, 3)                                      |
| `no-prose`                                      | Replace enforceable prose rules with checks; prune the rest by blinded ablation.                                                        | yes   | take the first half (§3, 3); ablation no          |
| Generator with `--check` (`tools/generate.mjs`) | One source per fact, stamped into copies; CI fails on a stale copy.                                                                     | yes   | take (§3, 2)                                      |
| `CONTEXT.md` glossary                           | One line per concept the design discussions use.                                                                                        | yes   | take (§3, 11)                                     |
| `changes/` fragments                            | Each change writes its own changelog file; a release folds them. No conflicts between branches.                                         | yes   | have (parked lines live in each card)             |
| `setup-pstack`, `models.json`                   | Model and effort per role.                                                                                                              | yes   | have (`models.roles` in `rachetari.json`)         |
| `poteto-mode` router + SessionStart hook        | Routes every task to a playbook; always on.                                                                                             | no    | no (19 KB every session; fights the card process) |
| `poteto-help`                                   | Help for pstack itself.                                                                                                                 | no    | no                                                |

### Principles (25)

All are short. Most are already Rachetari rules under other names.

| Principle                                                                                      | Here                                                          |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Laziness protocol, subtract before you add, minimize reader load                               | have (deslop, code-simplification, lint limits)               |
| Foundational thinking, model the domain, type-system discipline, boundary discipline           | have (typed packages, parse at the edge)                      |
| Redesign from first principles, outcome-oriented execution, migrate callers then delete legacy | have (refit plan)                                             |
| Exhaust the design space, experience first                                                     | have (`/plan` design directions, 4.22)                        |
| Build the lever                                                                                | have (scripts in `kit/`, `scripts/`)                          |
| Encode lessons in structure                                                                    | take (§3, 3)                                                  |
| Attack the premise                                                                             | have since today (builder role, fix rounds)                   |
| Fix root causes                                                                                | have (one fix round, then hold)                               |
| Prove it works, test behavior not implementation, sequence verifiable units                    | have (evidence rule, criteria checks)                         |
| Explain the number                                                                             | later (4.19)                                                  |
| Make operations idempotent                                                                     | have (sweep, attach checks, F15 tags); 4.21 adds stale claims |
| Separate before serializing shared state                                                       | later (4.21: one state file per card)                         |
| Guard the context window                                                                       | have (subagents, bounded searches rule)                       |
| Never block on the human                                                                       | no, by choice (stop-and-ask list stays)                       |

### Playbooks (22)

| Playbook                                                                                                        | Here                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Bug fix, feature, refactoring, opening a PR, shipping                                                           | have (card process; runner delivery). Take two rules: the refactoring "pin the behaviour first" and the PR body headings (§3, 7)       |
| Pause safely, session pickup                                                                                    | take (§3, 1)                                                                                                                           |
| Autonomous run, autopilot full and stack, hillclimb, eval                                                       | have, in part (`rachetari run`); the rest no                                                                                           |
| Babysit, worktree cleanup                                                                                       | have (`scripts/gc.mjs`, the sweep). Rule worth checking in the sweep: count uncommitted and untracked files before deleting a worktree |
| Investigation, runtime and trace forensics, perf, visual parity, prototype, multi-phase plan, authoring a skill | no (one-off; read them when the need comes)                                                                                            |

### Repo tooling

| Item                                                                       | Here                                                  |
| -------------------------------------------------------------------------- | ----------------------------------------------------- |
| gitleaks secret scan (pre-commit and CI)                                   | have (CI's `ci` job runs gitleaks before lint)        |
| OpenSSF Scorecard, dependency review, Renovate                             | no (later, if the repo goes public for the portfolio) |
| markdownlint                                                               | no (prettier formats the docs)                        |
| Script contracts in hooks (allow a script only with known argument shapes) | have, in spirit (`guard-commands.mjs`)                |

## 3. The refined list for Rachetari, in order

Each line is one commit or a few. Status is kept here as the work goes.

1. **Project memory.** `NOW.md` rewritten at every session end. `/handoff` works without a
   card. A new `/pickup` reads and verifies it. A `CLAUDE.md` line. Status: done 2026-12-21.
2. **One source for the command skills.** The repo's own `.claude/skills/` match
   `kit/setup/templates/skills/`, plus a test that fails on drift. Status: done 2026-12-21
   (`kit/repo-sync.test.ts`; `CLAUDE.md` is the kit's section too).
3. **Rule table and enforcement.** `CLAUDE.md` pairs each rule with what enforces it.
   `guard-commands.mjs` refuses `grep -r` and three-digit `{m,n}` repeats, and a second
   vitest run while one is going. Status: done 2026-12-21 (`.claude/rules/enforcement.md`,
   hook tests in `.claude/hooks/guard-commands.test.ts`).
4. **Comments.** A `/no-comments` command (comment-sicko's keep list, report only), a
   `/done` step that runs it on the card's diff, and eslint `reportUnusedDisableDirectives`.
   Then a pilot sweep of the runner package. Status: done 2026-12-21. Runner comment
   lines 500 -> 382 (`d843f9e`); the code behind its excuse comments fixed in `e89a663`
   (`emitSafely`, flat `killTree`, three named run-loop helpers, the verdict contract).
   Follow-up sweeps, one package each: engine (19% comments), runtime, card, cli, desktop.
5. **Rulings word for word.** `DECISIONS.md` and `open-questions.md` entries for owner
   rulings quote the owner. Status: done for 2026-12-21 (`NOW.md`); the rule goes in item 3.
6. **Reviewer role rules.** Name the one fact the change is safe because of. Flag stray
   conditionals added to unrelated paths. Classify bot comments fix, dismiss or ask.
   Status: done 2026-12-21 (`kit/setup/templates/agents/reviewer.md`).
7. **Builder role rules.** Quote the failing output, not the assertion. Pin behaviour
   before a refactor moves code. PR body headings: Why, What changed, Scope, Blast
   radius, Verification. Status: done 2026-12-21 (`kit/setup/templates/agents/builder.md`).
8. **Run report leads with what waits on you.** `questions.md` and the report open with
   one sentence on what waits, then one bullet per call with the pick, evidence and risk.
   Status: `questions.md` done 2026-12-21: it opens "Waiting on you: <card> (<kind>); <n>
   stash kept." or "Nothing is waiting for you.", and each hold carries a "Recommended:"
   line (`packages/runner/src/loop/report.ts`, `questions.test.ts`). The run report's
   head is unchanged.
9. **`unslop` as a taken skill.** `skills/docs/unslop/` with its notice, listed in
   `skills/INDEX.md`. Status: done 2026-12-21.
10. **`/plan` restates the goal and judges ideas.** A first step: restate the owner's goal
    in your own words; for each idea, name the measured problem it fixes or say "none".
    Status: done 2026-12-21 (`kit/setup/templates/skills/plan/SKILL.md`).
11. **Glossary.** `docs/glossary.md`. Status: done 2026-12-21.
12. **Secret scan.** Status: already there: CI's `ci` job runs gitleaks (pinned) before
    lint.

Deferred to their packages: one state file per card (4.21), CI-state test fixtures for PR
watching (4.20, 4.21), measurement checks (4.19), a verify skill for web repos (5.x),
exhaustiveness lint (needs type-aware lint).

## 4. Security note

A third-party scan flagged a dangerous command in one pstack skill file. Copy text by
hand, reading what is copied. Don't install the plugin into a repo the runner drives. All
three upstream sources are MIT, so copied text keeps its notice (Lauren Tan; Cursor;
Michael Denyer for the port).
