# Project memory across machines, and what to take from pstack

Written 2026-12-21. Source read: `michael-denyer/pstack-claude` at its main branch (the
Claude Code port of Lauren Tan's pstack, MIT). About 75 skills, 22 playbooks, 25
principles. Install: `/plugin marketplace add michael-denyer/pstack-claude`. This note
takes ideas and short text, not the plugin.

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

## 2. pstack's lessons, ranked for Rachetari

pstack's core idea: **when an agent repeats a mistake, change the repo so the mistake
can't happen. Writing another instruction doesn't count.** The skills and principles
apply that idea. Each line below names the pstack source, the Rachetari failing it
answers, and the change.

### Take now (text or a small script, no new dependency)

1. **Rule table: each rule paired with what enforces it.** (`correct`,
   `principle-encode-lessons-in-structure`.) Most of Rachetari's rules are prose. The
   2026-11-25 incidents became three rule files (`.claude/rules/search.md`,
   `memory-limits.md`, `test-runs.md`). Nothing enforces them, so they are a symptom.
   Change: add a table to `CLAUDE.md` pairing each rule with its enforcer, or "nothing
   yet". Then move enforceable rules into code:
   - `guard-commands.mjs` refuses `grep -r` and `{m,n}` with three-digit counts.
   - A test wrapper refuses to start while another vitest is running.

   A rule stays prose only when it needs judgment.

2. **One source for copied files.** (pstack's generator: facts stamped from one source,
   CI fails on a stale copy.) Measured 2026-12-21: `.claude/skills/{card,done,handoff,park}`
   differ from `kit/setup/templates/skills/` by 5, 52, 6 and 13 lines. The repo runs older
   copies of its own kit. Change: one source, plus a check (a test, or the `/setup` smoke
   test) that fails when the copies differ.
3. **Owner rulings, word for word.** (`recall` step 5, `session-pickup` step 2: "An agent
   summary is not the original ruling, and copies of one summary in several notes are
   one evidence chain.") Rachetari records rulings as summaries ("the recommended (owner,
   2026-12-21)"). Change: quote the owner's sentence next to the summary in
   `open-questions.md` and `DECISIONS.md`.
4. **Pause and pickup for sessions without a card.** (`pause-safely`, `session-pickup`.)
   See section 1. The useful parts of their checklist:
   - Stop at a safe point.
   - Make no irreversible move to pause.
   - Commit as `wip:`, saying in one line if the tree is broken.
   - The note says what was verified and what wasn't.
   - On pickup, redo nothing that is already done, and verify claims before building
     on them.
5. **Attack the premise after two failures.** (`principle-attack-the-premise`.) If two
   fixes that share one premise fail the same check, write the premise down and test it
   before trying a third fix. The runner already allows one fix round per stage. Change:
   when a card is held after a failed fix round, the question in `questions.md` names the
   premise both attempts shared, not just the failing output. One line in the fixer
   prompt and in the report.
6. **Lead with what waits on the owner.** (`ketchup`'s reply contract.) Change for the run
   report and `questions.md`:
   - Open with one sentence naming what waits on the owner, or saying nothing does.
   - Give each call its own bullet: the call, the agent's pick, what it changes, the
     evidence and the risk.
   - Never put a count where the list should be.

   This is the format for 4.20 `rachetari status`.

7. **A glossary.** (`CONTEXT.md`: names for the concepts design discussions keep reaching
   for.) Rachetari's names drift: Rivetari or Rachetari; card, lane, worker, foreman,
   army mode; judge or reviewer. Agents and portfolio readers both pay for that. Change:
   `docs/glossary.md`, one line per term, used by reviews.
8. **Candor over agreement.** (poteto-mode, Autonomy: "No is an acceptable answer ... A
   recommendation is a judgment, not a validation.") This answers the snowballing the
   owner described. Change: one line in the planning skill (`/plan`): when an idea is
   offered, say whether it earns its place, with the measured failing it fixes or "none".
   Pair it with `in-your-own-words` (restate the owner's goal before acting) as an
   optional `/plan` step.

### Take with the package already planned

9. **Give each lane its own state.** (`principle-separate-before-serializing-shared-state`:
   "Two workers writing their own field into one `state.json` is still shared
   mutation.") Lanes are now the default (up to 3). Two pieces of shared state are still
   unsafe:
   - The single `roots` set in machine care.
   - The one `.rachetari/run.json`.

   For 4.21 (queue and workers): one state file per card (`.rachetari/cards/<id>.json`)
   and one leftovers record per lane, merged only when read. The kit already moved
   parked lines into each card's `CARD.md` for the same reason. The repo's own
   `/handoff` hasn't caught up (item 2).

10. **Idempotent steps that recognize stale leftovers.** (`principle-make-operations-idempotent`:
    work out each step from the state that exists, and let the next run recognize
    anything the last run left behind as stale.) The runner mostly does this: the sweep,
    `attachCard` checking the branch, and F15 tags. For 4.21: a claimed queue item
    carries its machine and process id, so a crashed worker's claim is visibly stale.
    Write each file to a temporary path, then rename it into place.
11. **Models and effort per role.** (`setup-pstack`, `models.json`: verification runs on
    the cheap model, judgment one step lower, the strongest model only when two xhigh
    runs failed.) Refit 3.1 already plans this, citing pstack. Change: `rachetari.json`
    `models: { builder, reviewer, fixer }` with effort. The reviewer and check fixer
    default to a cheaper model than the builder.
12. **CI-state edge cases for PR mode.** (`watch-pr` replay fixtures: a cancelled check
    next to green ones, an approval-gated run, a PR with no checks.) `deliver: "pr"` now
    opens PRs. When 4.20 or 4.21 starts watching their CI, these three cases are its first
    tests. Each of them fooled a "wait until green" loop.
13. **Decision trail for unattended runs.** (`show-me-your-work`.) This is 4.19's
    `events.ndjson`. Take the rules:
    - Append only; a wrong call gets a new row that supersedes it.
    - Evidence is a pointer, never a paragraph.
    - One row per decision, not per action.
    - Rows that start with `= + - @` are escaped.
14. **A project `verify` skill.** (`create-verification-skill`: generates a skill that
    drives the app the way a user does, with a feature map.) Useful for portfolio repos
    (web apps): the reviewer runs it instead of trusting a self-report. Fits a later kit
    package (5.x).
15. **A fresh agent per fix round, and a closed gate when no reviewer can run.**
    (poteto-mode, Subagents.) This confirms what Rachetari already does: a fresh
    reviewer, a verdict bound to a sha, one fix round. Keep it. The one rule to check: if
    the reviewer can't run (quota, crash), the card must hold as `infra`, never pass. The
    end-of-run judge (4.18) keeps this. Make sure 4.21 workers keep it too.

### Leave out

- **The poteto-mode router and its SessionStart hook.** A 19 KB skill loaded on every
  session, plus a hook. It fights the card process and costs context. On 2026-12-21 the
  owner chose skills as text without their hooks (D-20).
- **`arena`, `swarm`, `thermos`, `interrogate` panels.** N parallel candidates or reviewers
  on mixed models. Too costly for one person, and against the free-memory limits. One
  idea is worth keeping for high-gate cards: a second opinion should come from a
  different model family, not a rerun.
- **Formal verification** (`statechart`, Lean, TLA+). Real value for concurrency proofs.
  Nothing in Rachetari needs it yet.
- **The multi-harness installer** (Codex, Pi, Copilot, Muse and others), `ketchup-video`,
  `autopilot-full`, `hillclimb`.
- **`no-prose`'s blinded ablation eval** (three conditions × three replicates, graded by a
  judge from another vendor). Do the cheap half now: delete prose that restates code,
  and move enforceable rules into checks (item 1). Run the ablation only if always-on
  text grows past a few hundred lines.
- **"Never block on the human" taken whole.** pstack proceeds on any reversible work.
  Rachetari's stop-and-ask list (dependencies, schemas and contracts, auth, tests, CI
  config) is already the set of changes that are expensive to undo or easy to game.
  Keep it. The waiting the owner felt came from the judge running after every card,
  which 4.18 fixed. It didn't come from the stop-and-ask list.

### Security note

A third-party scan flagged a dangerous command in one pstack skill file. Copy text by
hand, reading what is copied. Don't install the plugin into a repo the runner drives. All
three upstream sources are MIT, so copied text keeps its notice (Lauren Tan; Cursor;
Michael Denyer for the port).
