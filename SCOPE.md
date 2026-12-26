# Scope: the software factory

2026-12-02, rewritten. It replaces the 2026-11-24 version. If something isn't in this file,
it isn't being built. The build plan, with its numbers and work packages, is
[docs/refit-plan.md](docs/refit-plan.md).

## Who it's for

One person: me, on my own repos, across more than one machine. Not a team, not clients,
not a product.

## Goal

I write a document saying what I want done today. Claude scopes it, plans it into cards,
builds them, checks them, has each one reviewed by a session that didn't build it, and
delivers pull requests with a review packet. I don't sit at the computer watching a
session. I'm needed at two gates:

1. **Approving the plan,** in one message.
2. **Reviewing before release.**

Questions reach me as notifications, and I answer them when I get to them.

In a new repo, `/setup` first puts everything in place:
- three permanent branches;
- a worktree layout;
- CI/CD that is cheap in Actions minutes;
- the checklist and the fit files;
- a map of the code.

After that, the repo is kept in line from planning to production release, so it never
needs rewriting from scratch.

**Small changes must be fast.** I stopped using cards on the pilot after 2026-11-26
because the card system felt slow and inefficient for even basic changes. A small change
goes through the fast lane (below), not the full card ceremony.

## Goals

| #   | Goal                                    | How it's met                                                                               | How I'll know                                                                                                          |
| --- | --------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | Autonomy: day doc in, delivery out      | `/plan` and the runner                                                                     | My attention ≤ 10 min per card; my review ≤ 45 min per run; how many cards I undo                                      |
| 11  | Small changes are fast                  | The fast lane                                                                              | A basic change done in ≤ 15 min end to end, with ≤ 2 min of my attention                                               |
| 4   | Drop into any repo, new or existing     | `/setup`                                                                                   | Under 15 minutes; overwrites nothing; the first PR's CI ≤ 5 billed minutes                                             |
| 10  | CI that doesn't eat the free allowance  | The CI policy below                                                                        | ≤ 5 billed Linux minutes per card PR; ≤ 60% of the plan's monthly allowance                                            |
| 9   | One place to see it all                 | The shell, fed live by the runner's events                                                 | Every runner step on screen within 2 s; I open the shell instead of the files                                          |
| 5   | Right expertise and context per task    | Skills per card; the floorplan map of the code                                             | Cards with a skill need fewer review fixes; sessions that query the map use fewer tokens                               |
| 7   | Cheaper and faster than a plain session | Small fresh agents, local checks, caching                                                  | Same-sized work with and without the kit: tokens, minutes, my minutes (the refit's plain sessions are the "without")   |
| 3   | No holes                                | The repo checklist, every line with a check that runs                                      | Everything I later wish had been caught becomes a line                                                                 |
| 6   | Code that fits the repo                 | `DESIGN.md`, `CONSTRAINTS.md`, card scope, drift control                                   | Review comments about style and fit trend down; no rewrites                                                            |

Not kept: an AI "passed" that merges into `staging` or `main` unread, and anything for
teams or clients.

## The pieces

| Piece                   | File                                                     | Job                                                                                                     |
| ----------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Day doc                 | `days/<date>.md`                                         | What I want today: must, should, could; what done means; what not to touch; today's review budget      |
| Plan                    | `/plan <day doc>`                                        | Turns the day doc into cards sized to my review budget, with the questions it must ask before starting |
| Card                    | `CARD.md` on its own `card/<id>-<slug>` branch           | What one session does, how it's checked, what's out of scope, the assumptions it starts from            |
| Runner                  | `packages/runner`                                        | Runs approved cards unattended: build, check, review, re-check, merge, clean up, report                 |
| Review packet           | The PR body, and `days/<date>-report.md`                 | What I read before release, riskiest first                                                              |
| Config                  | `rachetari.json`                                         | Review budget, risk paths, models per role, CI and release policy, kit version                          |
| Device baseline         | `~/.rachetari/machine.json`                              | How many agents this machine runs while staying under 80% CPU and RAM                                   |
| Knowledge base          | `floorplan/`                                             | A map of the code: for me to understand changes, for sessions to query before searching                |
| Parking lot             | `BACKLOG.md`                                             | Where every off-card idea, bug and discovery goes                                                       |
| Checklist and stage     | `CHECKLIST.md`                                           | What must stay true, in fifteen sections; which stage the repo is at                                    |
| Fit                     | `DESIGN.md`, `CONSTRAINTS.md`                            | The repo's own conventions, written down once                                                           |
| Session rules           | section in `CLAUDE.md`, `.claude/rules/`, hooks          | Bind a session to its card; hooks enforce what must never happen                                        |
| Skills                  | `skills/`, `skills/INDEX.md`                             | Guidance per area                                                                                       |
| Commands                | `/setup`, `/plan`, `/card`, `/park`, `/done`, `/handoff` | One command each                                                                                        |
| History and metrics     | `cards/done/`, `days/`, `nights/`, `metrics/`            | Finished cards, run reports, one metrics line per card                                                  |
| Shell                   | the desktop app                                          | Reads all of the above across every registered repo, and the runner's live events                       |

Kept from Rivetari, used as-is: `review --pr` as advice, and each repo's own CI as a gate.

## Branches and worktrees

| Branch              | Role                                                     | Who writes it                                              |
| ------------------- | -------------------------------------------------------- | ---------------------------------------------------------- |
| `main`              | Production; tagged releases only                         | I merge `staging` → `main`                                 |
| `staging`           | Release candidate; full CI; deploys to staging           | I merge `develop` → `staging`; the runner opens the PR     |
| `develop`           | Integration; every finished card lands here              | The runner merges `low` cards; I merge `needs-you` cards   |
| `card/<id>-<slug>`  | One card; the branch name is the claim                   | One builder; the runner deletes it after merge             |
| `hotfix/<slug>`     | A fix from `main`, merged back into `staging` and `develop` | Me                                                      |

- `main`, `staging` and `develop` are permanent. A ruleset blocks deleting or
  force-pushing them, and `main` and `staging` take changes only through a PR with `ci`
  passing. Where GitHub can't enforce rulesets (a private repo on a free plan), a local
  hook and the runner refuse instead, and the checklist says so.
- **Worktrees** live in a sibling folder, `<repo>.wt/<card-id>`, never inside the repo.
  The runner creates one when a card starts, and after the merge removes it, deletes the
  card branch locally and on origin, and prunes. Nothing merged is left lying around: each
  run starts by removing `card/*` leftovers merged since, such as a card you merged from its
  PR, and `rachetari clean` lists the rest, of any name, and deletes it with `--go`.

## CI and CD

- **Checks run locally first.** The runner runs lint, typecheck and the affected tests
  before anything reaches GitHub.
- **A draft PR runs no CI.** A ready PR runs one Ubuntu job: lint, typecheck, affected
  tests and the secret scan. Docs-only changes run nothing.
- **The expensive legs run once per release, not once per card.** These are Windows,
  macOS and end-to-end tests. They run on `staging`, and nightly only when `develop`
  changed.
- **Every job has a time limit,** every workflow cancels superseded runs, and dependencies
  and binaries are cached.
- **CD deploys `staging` and tagged `main`.** Migrations run only in CD, never from an
  agent session.
- Details and the measurement script: the plan, section 3.

## Runs (day and night)

I approve a plan. The runner works through its cards while I'm away. When I'm back I
get a review packet per card and a digest.

**Before a run**

- Only cards from a plan I approved, each with runnable checks for every criterion, files
  in scope, out of scope, its assumptions, and no open question.
- A card that touches a risk path (auth, personal data, migrations, contracts, CI or agent
  config, dependencies) is `needs-you`. It never merges unattended. It is built and
  reviewed, then ends as a PR for me (owner, 2026-12-26). A risky file the card doesn't name
  stops it, and so does a new package. A run never builds a card that changes what steers
  the agents (`.claude/`, `CLAUDE.md`, `AGENTS.md`, `rachetari.json`).
- For a fix or feature card, the card names the new tests, and they must fail on the base.

**Per card**

1. A fresh builder in the card's worktree, cut from `develop`. It gets the card and the
   rules, and queries the map before searching the code.
2. The runner, not the agent, runs the checks and compares the diff against "Files in
   scope" and the risk paths.
3. On failure, one fix round by a fresh builder with the failure output. A second
   failure holds the card.
4. A fresh reviewer that didn't see the build judges the diff against the card. Its
   verdict covers one commit. A blocking finding needs a failing test or command. It gets
   one fix round by a fresh builder and a fresh re-review; a second block holds the card.
   **Each card is judged as soon as it is built** (owner, 2026-12-26), so a card that needs
   it can start. This replaces the ruling of 2026-12-21 that the judge runs at the end,
   when one card ran at a time; `"review": "end"` in `rachetari.json` keeps that order:
   every runnable card is built and pre-checked, then all are reviewed in one batch.
5. `develop` is merged into the card and the checks run again. Then a `needs-you` card
   waits as a PR for me, and a `low` card does too when `rachetari.json` says
   `"deliver": "pr"`; with `"deliver": "merge"` a `low` card merges into `develop`.
6. When only part of a card needs me, the rest merges and the held part becomes a
   drafted follow-up card carrying its question (owner, 2026-12-02).

**Limits**

- **The review budget is my reading, and a run carries on through everything I approved**
  (owner, 2026-12-26). Only a card that ends in a pull request counts. When the open pull
  requests reach my budget, the cards that would add one wait for the next run and the
  rest go on.
- **A card doesn't wait for me to merge the one it needs** (4.17; owner, 2026-12-26). It is
  built on that card's branch and ends as a pull request too, which says what to merge
  first. A card on a held one still waits.
- **A run ends when three cards in a row fail** for a reason of their own, since the next
  would likely fail too. Questions for me don't count.
- **Width.** Lanes by default: as many as the machine's slots allow, at most 3, for cards
  whose files in scope don't overlap. It drops to 2 while the machine has under 4 GB free
  (owner, 2026-12-02; one lane stopped being the default on 2026-12-21, after the WorkStep
  trial measured the one-lane runner at one PR in the time the manual line made four).
- **Per card:** a time cap and one fix round. **Per run:** a card cap, a time cap, and a
  clean stop when the usage limit is hit.
- **Where runs execute:** natively on this PC for now (owner, 2026-12-02). Claude Code's
  sandbox doesn't run on native Windows, so:
  - the runner pushes with a token limited to this repo's branches and pull requests;
  - agents get an environment with no database or deploy credentials;
  - reading `.env` files is denied.
- **Shared databases:** until runs are sandboxed, a run may write to a shared database
  only through the runner, never from an agent session, and every write is listed in
  the report (owner, 2026-12-02).
- Nothing is pushed to `staging` or `main` by the runner. I merge those.
- Tool problems are parked with `[tool]`, never fixed during a run.
- The report is written after every merge, so a crash loses nothing, and a run resumes
  where it stopped.
- A card a builder stopped with a question carries on once I answer: I answer it on the
  shell's Now, or in `.rachetari/questions.md`, and `rachetari run --resume` (a plan first, then `--go`)
  gives the next builder the question and my answer, on the card's own branch. A question
  I left open stays held.

**What this does and doesn't promise.** Every merged card passed its own checks, the
repo's checks and an independent review, and anything doubtful was held rather than
guessed. A pass is still not safe to release unread: in an earlier pilot the reviewer
missed about half of the known defects. My review before release is part of the system.

## The fast lane

A basic change (one or two files, no risk path, about 50 lines or fewer) doesn't need a
drafted card:

- I give a one-line request.
- The runner writes a minimal card itself: a title, its best guess of the files, and one
  criterion, that the checks pass.
- Then build, checks, a short review, merge.
- If the change turns out bigger, or hits a risk path, it stops and becomes a normal card.

Built as `rachetari fast "<request>" [--files a,b] [--go]` (dry run without `--go`). The
card takes the next free id and is committed as the card branch's first commit. With no
`--files`, any file is in scope and the size limit does the fencing. Past 50 lines or 2
files it is still reviewed, but goes to me as a PR instead of merging. A risk path holds
it like any card. Any diff of 50 lines or fewer gets a lighter reviewer (`sonnet`, medium
effort), unless `rachetari.json` `models.roles.reviewer` names one other than the kit's
default (`opus`, high), or `userOwned` lists it.

## More than one machine

Everything the kit knows is a file in the repo, so git is the transport. No server, no
sync service, no shared state outside the repo.

- **A live card lives on its own branch.** `CARD.md` is committed only on its card
  branch, never on `develop` or `main`.
- **The branch name is the claim.** If the push is refused because the branch exists, the
  card takes the next id.
- **One machine holds a card at a time.** `Held by:` names the machine. `/handoff`
  writes a resume point, commits, releases the hold and pushes.
- **The backlog merges itself** (git's union merge), as do the metrics files.
- What does not travel: chat history, uncommitted or git-ignored files, local env files,
  installed dependencies, each machine's sign-ins, the runner's live events, and the
  floorplan map unless I choose to commit it.

## Done tests

1. **Day:** one day doc, at least six cards. Per card: my minutes, edits outside scope,
   defects found in review and after merge. Target: ≤ 10 minutes of my attention per
   card, ≤ 45 minutes of review per run.
2. **Fast lane:** five basic changes. Target: each ≤ 15 minutes end to end, ≤ 2 minutes
   of mine.
3. **Setup:** `/setup` on a new repo and an existing one. Under 15 minutes, nothing
   overwritten, the first PR's CI ≤ 5 billed minutes.
4. **Handoff:** start a card on the laptop, `/handoff`, finish it on the PC without
   typing any context.
5. **Night:** three cards, then six, within the review budget. Per night: cards merged,
   held, undone in the morning, my morning minutes.

## Build order

The refit is built in the phases of [docs/refit-plan.md](docs/refit-plan.md), by **plain
Claude Code sessions, not by this repo's own card process** (owner, 2026-12-02). Each
work package is one branch, `refit/<wp>-<slug>`, and one PR into `develop` that I merge.

**Freeze until Phase 8:** no runs of the line or night mode on this repo, and no new
shell views except the overhaul in Phase 7 (owner, 2026-12-25, D-26).

Phase 8 is the full audit: the refit's `/setup` and guidelines run on Rachetari itself,
and its findings are the first cards Rachetari builds for itself. The done tests run
there. Only after that does it go back to other projects (Phase 9).

## Non-goals

Not built, not extended, not fixed:

- The old task pipeline: beats, routes, proof types, leases.
- An AI judge or approval whose pass merges into `staging` or `main` unread.
- Router, skill registry code, skill lock, sync, sectors. Skills are plain folders
  picked per card.
- Trust ladder and autonomy levels. One rule: hold when unsure.
- Team, roles, client repos, eject, GitHub App features, billing.
- The posture catalog's engine and the nine gates. Only its list of controls feeds the
  checklist.
- New shell views beyond Phase 7's, or shell logic that doesn't read the files above or
  the runner's records.
- Signed ledgers. Git history and the run reports are the record.
- More than 3 lanes, army mode, Managed Agents, a merge queue.

## Rules for changing this file

1. A new item gets in only by replacing an item already here, or by a measurement
   showing it would save my time.
2. Tool work and product work never share a session. A tool problem found during product
   work gets a workaround and a `[tool]` line in `BACKLOG.md`.
3. Width follows "Limits" above: lanes by default, at most 3, within the machine's
   slots and my review budget.
4. This file is reviewed once a week, not mid-session.

## Later, each only after it's measured

| Candidate                                                     | Add it when                                                                                                   |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Scope fence (a hook that refuses off-card edits)              | Off-card edits happen despite the runner's scope check                                                        |
| Sandboxed runs (WSL2, a devcontainer or cloud sessions)       | Before runs need real credentials or data, or when I settle the long-term place to run them                   |
| The Agent SDK in the runner                                   | I choose API billing; it needs an API key, so every run would be billed per token                             |
| An advisor model for builders                                 | An A/B on the same kind of cards shows fewer reviewer blocks and fix rounds for less than its cost            |
| The floorplan map as standing context for every session      | Phase 2.4 shows sessions that query it use fewer tokens than sessions that don't                              |
