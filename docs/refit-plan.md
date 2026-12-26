# Rachetari refit plan

2026-12-02. Written from the status report (`STATUS-2026-12-02.md`), this repo, the pilot
repo (`breathband-console`, `bb-night`), GitHub's Actions billing pages, and the current
Claude Code docs. Nothing here has been built yet.

**Evidence labels**, as in the status report: **Checked** = run or read on 2026-12-02.
**Recorded** = taken from a repo file, not re-run. **Estimated** = my arithmetic on
checked or recorded numbers.

---

## 0. What this plan is for

**The goal (owner, 2026-12-02):** write a document saying what I want done today. Claude
scopes it, plans it, builds it, checks it and delivers it, without me sitting at the
computer watching a session. In a new project, `/setup` puts everything in place first:
efficient CI/CD, permanent branches, clearly marked worktrees. After that the system keeps
the project in line from planning to production release, so it never needs rewriting
from scratch.

**What the finished system does:**

```
day doc ──► /plan ──► one approval ──► runner (unattended) ──► review packet ──► release
 (you)      cards,     (you, 1 msg)     build → check → fresh     + digest           develop → staging → main
            sized to                    review → re-check →       (you, ≤45 min)     (you merge; CD deploys)
            your review                 merge → clean up
            budget                      notifies you only when it needs you
```

You're needed at two gates: **approving the plan**, and **review before release**. Questions
reach you as notifications and are answered asynchronously. Nobody watches a session.

**Sequence (owner's rule):**

1. **Phases 1–7** build the refit with **plain Claude Code sessions**, not with Rachetari's own
   process (section 1).
2. **Phase 8** is the full audit: the refit system's `/setup` and guidelines run on
   Rachetari itself, and its findings are the first cards the system works. This is
   the first time Rachetari builds Rachetari.
3. **Phase 9** is the first real new project.

Scratch repos used for testing along the way are test fixtures, not projects.

**Minimum path to the vision**, if you want results before everything is done: 1.9 (the
floorplan knowledge base, first, because it makes every later session cheaper), 1.1, 1.5,
2.1, 3.2–3.4, Phase 4 (one lane), 5.2–5.3, 5.6 (the fast lane), 6.1. Everything else can
follow it.

---

## 1. Rules for refit sessions

These live in `CLAUDE.md`, under "Work without a card (this repo only)": start with
`/pickup`, one branch and one draft PR into `develop` per piece of work, park in
`BACKLOG.md`, evidence in the commits and the PR body. No per-package line in
`metrics/refit.ndjson`: metrics are written on merge (owner, 2026-12-21), and they still
give the "without the kit" half of the comparison done test (8.4). The session prompt
that used to be pasted here contradicted `CLAUDE.md` (ready PRs, no `/handoff`, parking
in the PR body) and is gone.

---

## 2. Baseline and targets

| Measure                                                                          | Baseline                                                                                                                                                                                                                                                                                                  | Target                                                            |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Your attention per card                                                          | Not recorded                                                                                                                                                                                                                                                                                              | ≤ 10 min (`SCOPE.md`)                                             |
| Review load per run                                                              | Pilot night: ~25–33k reviewable lines in 3 h, 9k of them tests (Checked: git diff on `bb-night`, without lockfiles, JSON, Markdown, seeds and cards)                                                                                                                                                      | Run output capped at your review budget; ≤ 45 min of review a day |
| Cost per merged card, API-equivalent                                             | ~$2.50 (all Sonnet 5.5) to ~$6 (all Opus 5.5) (Estimated from Recorded tokens: 332M cache read, 7.3M write, 0.9M out, 25 cards)                                                                                                                                                                           | ≤ $3 with the same reviewer block rate                            |
| Average context per request                                                      | ~140K tokens (Estimated: 332M ÷ 2,332 messages)                                                                                                                                                                                                                                                           | ≤ 60K                                                             |
| Fresh reviewer blocks                                                            | 6 of 25, all real defects (Recorded)                                                                                                                                                                                                                                                                      | Tracked; post-merge defects trend down                            |
| Integration breaks                                                               | 3 of 25, caught by re-check (Recorded)                                                                                                                                                                                                                                                                    | None reach `develop`                                              |
| Open questions inside merged cards                                               | 24 (Recorded)                                                                                                                                                                                                                                                                                             | 0: a card with an open question doesn't merge                     |
| CI billed minutes per card PR                                                    | Rachetari: 14 Linux + 9 Windows ($0.17 if it were private) (Checked, one run). Pilot: 27–35 Linux ($0.16–0.21), of which e2e is 23–31 (Checked)                                                                                                                                                           | ≤ 5 Linux minutes per card PR; the full suite once per release    |
| Pilot e2e                                                                        | 8 of the last 10 e2e jobs stopped at ~31 min (cancelled): billed, no result (Checked)                                                                                                                                                                                                                     | No timeouts; ≤ 10 min                                             |
| Pilot Actions spend (BreathBand org, Free plan: $12/month ≈ 2,000 Linux minutes) | ~53 CI runs since 11-27 at ~30 min ≈ 1,400–1,800 min in 6 days (Estimated)                                                                                                                                                                                                                                | ≤ 60% of the allowance per month                                  |
| Local test suite (Windows)                                                       | 12 min; 1 test timed out at 176 s (Recorded)                                                                                                                                                                                                                                                              | Green 3 runs in a row; ≤ 6 min                                    |
| Shell freshness                                                                  | Re-reads the kit files from git every 2 s (10 s for other repos), so it sees committed state only: an agent's uncommitted work and the steps between commits (checks running, review under way) are invisible. Origin and CI refresh every 60 s (Checked: `now.ts`, `watch.ts`, `fetch-loop.ts`, `ci.ts`) | Every runner step on screen within 2 s                            |
| Stale branches                                                                   | 70 `card/*` branches on origin (Checked)                                                                                                                                                                                                                                                                  | No merged branch older than a day                                 |
| Tool vs product work                                                             | 91 of 173 backlog lines are `[tool]`; 32 of 64 cards were shell (Checked)                                                                                                                                                                                                                                 | ≤ 1 card in 4 on the tool after Phase 8                           |
| Cards used on the pilot since the night                                          | 0 of 97 commits carry `Card:` (Checked)                                                                                                                                                                                                                                                                   | Phase 0.6 records why                                             |

**Prices used:** Opus 5.5 $4 in / $20 out per million tokens, cache reads $0.20; Sonnet 5.5
$2 / $10, cache reads $0.10. Cache writes cost 1.25× input (5 min) or 2× input (1 h).
**Actions rates** (GitHub's billing page, Checked): Linux $0.006/min, Windows $0.010/min,
macOS $0.062/min. Each job is rounded up to a whole minute. Public repos and self-hosted
runners are free.

---

## 3. Conventions every repo gets (what Phase 3's `/setup` writes)

### Branches

| Branch              | Role                                                              | Who writes it                                              |
| ------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- |
| `main`              | Production. Tagged releases only.                                 | You merge `staging` → `main`                               |
| `staging`           | Release candidate. Full CI and deploy to the staging environment. | You merge `develop` → `staging` (the runner opens the PR)  |
| `develop`           | Integration. Every finished card lands here.                      | The runner merges `low` cards; you merge `needs-you` cards |
| `card/<id>-<slug>`  | One card. The branch name is the claim.                           | One builder; the runner deletes it after merge             |
| `hotfix/<slug>`     | Fix from `main`; merged back into `staging` and `develop`         | You approve                                                |
| `refit/<wp>-<slug>` | Refit work only (this plan)                                       | One plain session per work package                         |

**Rulesets** on `main`, `staging` and `develop`: no deletion, no force-push. `main` and
`staging` also need a PR and a green `ci`.

- GitHub enforces rulesets only on public repos, or private repos on a paid plan (per
  GitHub's docs; recheck when you set it up). The pilot's 403 on protection APIs fits this.
- Where they can't be enforced, `/setup` says so. The fallback is the local hook (1.5)
  plus the runner refusing to push to those branches, and it writes a failing checklist
  line that names the gap.

### Worktrees

- **Location:** a sibling folder `<repo>.wt/<card-id>`, never inside the repo. Inside the
  repo, vitest, eslint, tsc and search pick them up (Rachetari's vitest excludes only
  `node_modules` and `dist`, Checked).
- **Registry:** `git worktree list`. Never paths typed by hand.
- **Lifetime:** created by the runner when a card starts; removed by the runner after
  merge (4.4). `rachetari gc` sweeps the rest, dry run first, and pauses on uncommitted or
  unpushed work.
- **Claude Code's own `.claude/worktrees/`** goes in the ignore lists of vitest, eslint
  and prettier too.

### CI (cheap by default)

| Event                                    | What runs                                                                         | Why                                                                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Push to a **draft** PR                   | Nothing                                                                           | The runner already ran the checks locally. This was the biggest waste: builders push after every step. |
| PR marked ready, or a push to a ready PR | **One** Ubuntu job: lint, typecheck, tests for the affected packages, secret scan | One job means one rounding-up; 15 small jobs means at least 15 billed minutes                          |
| Docs-only change                         | Nothing (path filter)                                                             |                                                                                                        |
| Push to `develop`                        | The same Ubuntu job, plus e2e only if app paths changed                           | Integration check, once per merge                                                                      |
| PR or push to `staging`                  | Full matrix: Windows and any macOS legs, all e2e, build                           | Once per release, not once per card                                                                    |
| Push or tag on `main`                    | Build and deploy                                                                  |                                                                                                        |
| Nightly                                  | Full matrix only if `develop` changed in the last 24 h                            | No empty nightlies                                                                                     |
| Label `e2e` on a PR                      | e2e on demand                                                                     |                                                                                                        |

**Every workflow also has:**

- A concurrency group with cancel-in-progress.
- `timeout-minutes` on every job.
- A time limit on install steps.
- Dependency and browser/Electron binary caches.
- One `ci` aggregator job as the only required check.

**Private repos:** a self-hosted runner on your PC costs no Actions minutes (GitHub's
billing page). Use it only on private repos, never public ones, where a fork's PR could
run code on your PC. The PC must be on.

**Measured, not guessed:** `scripts/ci-minutes.mjs` (1.2) reports billed minutes by OS for
any repo, per run and per month against the allowance.

### CD

- Deploy on push to `staging` (staging environment) and on a `main` tag (production).
- Migrations run only in CD, never from an agent session, and production migrations need
  your approval in the workflow.
- Agent sessions never hold deploy or database credentials.

### Config and the device baseline

- **`rachetari.json` (committed):**
  - The review budget: lines and cards per run, minutes per day.
  - Risk paths: globs that are always `needs-you` (auth, PII, migrations, contracts,
    CI/agent config, dependencies).
  - Model and effort per role, with a budget level (large / medium / small).
  - The CI policy above, and whether the repo uses `staging`.
  - The kit version.
- **`~/.rachetari/machine.json` (per device, not committed):**
  - Cores, RAM, and load at idle.
  - Peak load of one agent's real workload.
  - Slots that keep CPU and RAM under 80%.

---

## 4. Phases

Each work package (WP) gives what it changes, whether it **needs you** (it touches a
dependency, CI or agent config, deletes something, or changes a test), and when it's done.
A gate ends each phase; don't start the next phase's runs before it passes.

### Phase 0: Decisions (you, about 2 hours, no code)

**Decided by the owner, 2026-12-02:**

- **0.1 Public, for now.** The `LICENSE` is still open.
- **0.2 `SCOPE.md` rewritten** to the new goal.
- **0.3 Open questions** answered with the recommended options. T-0071 is not marked
  ready (freeze); its rules move into 5.5.
- **0.4 PR #85 closed** as superseded by 1.1. PR #68 and the `develop` → `main` merge are
  still open.
- **0.5 Freeze** accepted.
- **0.6 Why the pilot stopped using cards:** "the card system felt slow and inefficient
  for even basic changes." Phase 5 therefore adds a fast lane (5.6), and its targets are
  in `SCOPE.md` goal 11.
- **0.7 Runs execute natively on this PC** (option a) until there's a better long-term
  place.
- **0.8 Take floorplan.** 1.9 reviews its scripts first.

The original options, for reference:

- **0.1 Public or private**, and a `LICENSE`. This decides whether rulesets are enforced
  here (section 3) and what Actions costs.
- **0.2 Rewrite `SCOPE.md` to the new goal.** Day doc in, delivery out; two human gates;
  the runner replaces "one small script". Keep rules 1 and 2. Every future session reads
  this file, so it has to say what we're now building. This plan's section 0 is a draft.
- **0.3 Answer `docs/open-questions.md`** (T-0067, T-0070, T-0071). Mark the ones this plan
  supersedes.
- **0.4 Close PR #68.** Close #85 (superseded by 1.1). Merge `develop`'s 3 docs commits
  into `main`.
- **0.5 Freeze until Phase 8:** no runs of the line or night mode, no new shell views.
- **0.6 Write one line here on why the pilot stopped using cards after 11-26.** It shapes
  Phase 5: if the kit got in the way, Phase 5 trims it harder.
- **0.7 Where unattended runs execute.** Claude Code's sandbox doesn't run on native
  Windows. Pick one; you can change it later:
  - **(a) This PC, native.** Credentials limited to a fine-grained token for one repo
    (contents and pull requests), with no deploy or database credentials. Simplest.
  - **(b) WSL2.** Real sandboxing. Repos must then live on the Linux filesystem: pnpm and
    vitest over `/mnt/e` are very slow.
  - **(c) Claude Code cloud sessions or routines.** An isolated VM with the repo cloned,
    covered by your plan's usage, no load on your PC. It can't run Windows-only checks
    and needs an environment setup script. Routines are a research preview.

  Recommendation: (a) for day runs, then try (c) for nights in 4.7.

- **0.8 Take floorplan** (shelved as S-05, issue #9). It was shelved for four lines a
  scanner flagged in an older copy (two `exfiltrate` regex literals, two "skip tests"
  mentions) and because `SCOPE.md` deferred the map generator. Today it's a Claude Code
  plugin (v0.11.0, MIT). Its docs say: no hooks, no install scripts, no telemetry, and the
  map server listens on 127.0.0.1 only. Decide after one read of its `scripts/` folder
  (1.9 does that first). Install it as your own plugin, not vendored into `skills/`.

**Gate 0:** `SCOPE.md` matches this plan's goal; the open questions are answered; 0.7 is decided.

### Phase 1: Stop the waste (plain sessions; all independent)

- **1.1 CI refit for Rachetari** _(needs you: CI and agent config)_. `.github/workflows/ci.yml`:
  - Apply the CI table in section 3.
  - Fold PR jobs into one Ubuntu job.
  - Move Windows legs to `develop`, `staging` and `main` pushes plus nightly.
  - Run desktop-e2e on `develop` pushes, nightly, and the `e2e` label, with an install
    time limit and cached binaries. Make it count in `ci` wherever it runs. The install
    step's retry loop from the closed PR #85 (`card/T-0068`) can be reused. Fix its
    package filter, which still names `rivetari-desktop`.

  In the **same PR**, change `.claude/agents/inspector.md`: "start only on a green `ci`"
  becomes "start on the runner's green local checks". Draft PRs no longer get CI, so the
  two must land together.

  Done when a card-sized PR costs ≤ 5 billed Linux minutes and a docs-only PR costs 0–1,
  measured with 1.2.

- **1.2 `scripts/ci-minutes.mjs`.** For a repo: billed minutes per run by OS (jobs API,
  each job rounded up), totals per month, and percent of the plan's allowance. Done when
  it reproduces section 2's CI numbers for both repos.
- **1.3 Pilot CI (optional, in `breathband-console`, a plain session there)**
  _(needs you)_. This is where the money is: a private repo in a Free org.
  - Find why e2e runs into its 30-minute limit.
  - Apply the section 3 table: no e2e on PRs except by label; concurrency cancel; job
    time limits.

  Done when e2e finishes in ≤ 10 min, or doesn't run on PRs at all.

- **1.4 Local tests reliable on Windows** _(needs you: test edit)_. Give the test
  fixtures' git calls a timeout and set `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`
  and `windowsHide`, starting from `card-commit.test.ts`. Done when `pnpm test` passes 3
  runs in a row on this PC, with the times recorded.
- **1.5 Rules enforced in code** _(needs you: agent config)_.
  - A PreToolUse hook matching `Bash|PowerShell` that denies `gh pr merge`, `gh pr ready`
    and pushes to `main` or `staging`.
  - `disable-model-invocation: true` on the kit skills, in the templates and here.
  - Rules that live only in Claude's memory (one test runner at a time, free-memory
    limits, no regex with huge repeat counts) moved into `.claude/rules/`.

  Done when the hook blocks a test command in both shells.

- **1.6 Electron** _(needs you: dependency)_. Move to a supported major, at least 41.10.6.
  Done when `pnpm audit` shows no high Electron advisories and CI e2e is green.
- **1.7 Docs truth.** Correct `DESIGN.md` (there is a UI), the coverage line in
  `CHECKLIST.md`, and the README's "phase 3" skills note. Fix Rivetari names in `cli.ts`,
  `review.ts`, the kit templates and root `package.json`. The `.rivetari/` paths in review
  code (`banned.ts`, `protected.ts`, `usage.ts`) are a contract change: _needs you_.
  Status of the contract part: done 2026-12-21 at the owner's request (D-22). Package
  names, the bin, `.rachetari/` paths, the judge's marker and heading, `refs/rachetari/*`
  and `RACHETARI_CALL_TIMEOUT_MINUTES`; each old name is still read, never written.
- **1.8 One-time cleanup** _(needs you: deletes)_. `scripts/gc.mjs --dry-run` lists merged
  `card/*` branches (70 on origin), stale worktrees, `day/2026-11-25` (if its contents are
  on `main`) and `chore/rename-rachetari`. You approve the list, then it deletes. The
  script is reused in 4.4.
- **1.9 Knowledge base of Rachetari with floorplan** _(needs you: 0.8)_. Do this one
  **first** in Phase 1: every other work package gets cheaper with it.
  1. Read floorplan's `scripts/` for network calls and what it runs (its docs list:
     git read-only, node, `claude -p` read-only for the Ask bar, `cmd /c start` to open
     the browser). Report before installing.
  2. Install the plugin and run `/floorplan` on Rachetari. It writes `floorplan/`: the
     interactive map `index.html` (the shell's Map tab already shows it), `architecture.json`
     (parts, flows, a tour), a one-line description per file and route, and
     `recent-work.json` (what changed recently, and why).
  3. Opt in to its `CLAUDE.local.md` note, which tells sessions to use
     `floorplan/query.mjs` (find, show, path, overview) before searching the code. The
     file is uncommitted and local, so it stays out of the card rules.
  4. After each merged refit PR, refresh it. The refresh re-scans with scripts that cost no
     tokens; only new or changed items need AI descriptions.

  Done when the Map tab shows Rachetari and a refit session answers "where is X" from the
  query before searching. Note: floorplan ignores its own folder in git, so each machine
  builds its own map. Decide in 8.1 whether to commit `architecture.json` and the
  descriptions so the laptop and PC share one.

**Gate 1:** PR CI ≤ 5 billed minutes; `pnpm test` green locally; the hook works in both
shells; no stale branches.

### Phase 2: Measurement (before anything is judged)

- **2.1 Metrics records.** `metrics/cards.ndjson` and `metrics/refit.ndjson`, one JSON
  line each, appended on merge:
  - id, start and end
  - your minutes (entered at merge: `--mine <n>`)
  - cost and tokens per agent (from `claude -p --output-format json`: `total_cost_usd`,
    `usage`)
  - fix rounds, reviewer verdict, reviewable lines, CI minutes
  - later, post-merge defects, via a `Fixes-card: <id>` trailer on fix commits

  Add `metrics/*.ndjson merge=union` to `.gitattributes` in the same PR, so appends from
  different branches never conflict.

- **2.2 `scripts/report-week.mjs`.** A weekly table against section 2's targets.
- **2.3 Port `usage-since.mjs`** from the pilot, for interactive sessions.
- **2.4 Does the knowledge base pay?** Log each refit work package with a `map: yes|no`
  field (whether the session used the floorplan query, 1.9). Compare tokens and minutes
  for packages of similar size. This is `SCOPE.md`'s condition for the "context slice":
  add it when it shows fewer tokens per card.

**Gate 2:** 3 refit work packages have metrics lines.

### Phase 3: New-project setup v2 (`kit/setup/`)

- **3.1 `rachetari.json`** written by `/setup` (section 3), with defaults and a version
  marker, so re-runs replace only the defaults they recognise (taken from pstack's setup).
- **3.2 Branches and rulesets.** Create `develop` and `staging` from `main` if missing.
  Apply rulesets through `gh api` where the plan allows; otherwise use the fallback in
  section 3, plus a checklist line.
- **3.3 Worktree layout** (section 3), plus the ignore entries.
- **3.4 CI template**, per stack, from section 3, written as `ci.kit.yml` beside an
  existing workflow, never over it. `/setup` also prints the expected monthly minutes at
  2 PRs a day and the plan's allowance.
- **3.5 CD template** (section 3). Only written when the repo deploys.
- **3.6 Device baseline.**
  - `rachetari baseline` writes `machine.json`. On Windows, CPU comes from sampling
    `os.cpus()` twice, because `loadavg` is always 0 there.
  - Vitest's `maxWorkers` is set from it.
  - Heavy commands take a lock file.
  - `/setup` runs it when it's missing.
- **3.7 Distribution** _(needs you: writes into `~/.claude`)_, in the order of the owner's
  answer to T-0067:
  1. First, `pnpm kit:install`: installs or replaces the machine's copy and stamps it with
     `.kit-version`; `--check` reports a stale copy.
  2. Then, the kit as a Claude Code plugin in a marketplace repo (private is fine), with
     versions.

  `/setup --update` re-applies templates, with `.kit` copies beside files that differ.
  This closes T-0067.

- **3.8 Knowledge base on setup.** `/setup` offers floorplan. For an existing repo it
  builds the map. For a new repo with no code, floorplan's blueprint mode drafts
  `plan.json` from your product document, so `/plan` (5.2) starts from a shared picture
  of the parts.
- **3.9 Smoke test** on two scratch repos, one empty and one existing. Done when it takes
  < 15 min, overwrites nothing, and the first PR's CI is ≤ 5 billed minutes.

**Gate 3:** 3.9 passes on both scratch repos.

### Phase 4: The runner (unattended execution)

`packages/runner`, TypeScript, no new dependency. It drives `claude -p` with your existing
Claude Code login.

- **Why not the Agent SDK:** it needs an API key unless Anthropic approves otherwise, so
  every run would be billed per token (~$60–145 for a night like the pilot's). It's the
  upgrade path only if you choose API billing.
- **Per agent:**
  - `--output-format json` (cost, turns and errors per agent).
  - `--max-turns`.
  - A fixed model and effort per role.
  - The role file's instructions, and the card.

- **4.1 Preflight.**
  - The repo's drive is mounted. `E:` is a Dev Drive VHDX attached by hand, and a restart
    detaches it.
  - The main checkout is clean.
  - Slots are free (machine.json plus a live CPU/RAM check) and review budget remains.
  - The card is valid (5.4), approved, and not in a risk path.
  - Agents start with a scrubbed environment: no database or deploy variables, and deny
    rules for reading `**/.env*`. A worktree doesn't copy untracked files, but an agent
    can read the main checkout by absolute path, and the pilot night ran migrations from
    a `.env.local`.
  - Until runs are sandboxed, a shared-database write is done only by the runner, from
    its own environment, and listed in the report (the owner's answer to T-0070 Q2).
  - Runs execute natively on this PC (0.7), pushing with a token limited to this repo's
    branches and pull requests.
- **4.2 Per card:**
  1. Create the worktree from `develop`.
  2. Run a fresh builder.
  3. **The runner** runs the checks itself: lint, typecheck, affected tests, the diff
     against "Files in scope", and detectors for stop-and-ask diffs (dependency files,
     migrations, risk paths, existing tests changed or deleted, CI or agent config).
  4. On failure, one fix round by a **fresh** builder given the failure tail. A second
     failure holds the card.
  5. A **fresh** reviewer (Opus, never saw the build). Its verdict is bound to the
     commit, and a blocking finding needs file:line plus a failing test or command.
  6. Merge `develop` into the card branch and re-run the checks (integration).
  7. `low` cards: merge into `develop` with `--no-ff` and push. `needs-you` cards: open
     the PR and wait.
- **4.3 Stops cleanly** on: the review budget reached, the card cap, the time cap, a
  usage-limit error (stop, don't retry in a loop), or two infrastructure holds in a row.
- **4.4 Cleanup after every merge:**
  1. Check the merge (`merge-base --is-ancestor`).
  2. `git worktree remove`, then `prune`.
  3. `git branch -d`, then delete the remote branch.
  4. Never `main`, `staging` or `develop`.
  5. Pause on uncommitted or unpushed work.
- **4.5 Crash safety:** a state file `.rachetari/run.json` (gitignored), and the report
  section written after **every** merge, so a restart loses nothing.
  `rachetari run --resume` picks up where it stopped. This closes T-0069 and the pilot's
  top request.
- **4.6 Context and cache:**
  - A fresh agent per card and per fix round.
  - Test output trimmed to the failures and the tail.
  - Same model and effort per role for the whole run.
  - `CLAUDE_CODE_PROMPT_CACHE_TTL=1h` and `subagentPromptCacheTtl: "1h"`. Each
    `claude -p` is a main conversation; test runs outlast the 5-minute cache.
  - Standing rules in role files and `.claude/rules/`; briefs hold ids and paths only.
  - Builders and reviewers query the floorplan map before exploring, if 2.4 shows it pays.
    The runner refreshes the map once at the end of a run, not after every card.
- **4.7 Backend B (optional):** the same steps on Claude Code cloud sessions or routines,
  for nights (0.7c).
- **4.8 Notifications:**
  - Held, question, finished, or stopped: a Windows notification through the shell.
  - Optionally a phone push through a private notification topic.
  - The questions themselves go to `docs/open-questions.md` on `develop`.
- **Lanes:** one by default (`SCOPE.md` rule 3). 2–3 only for cards whose files in scope
  don't overlap, within the machine's slots.

**Gate 4,** on a scratch repo:

- 3 cards run unattended.
- A forced check failure ends held.
- A killed run resumes.
- Zero stale worktrees or branches remain.
- The report is complete.

#### 4.13 to 4.18: from the WorkStep trial

The first real project (`docs/workstep-trial-findings.md`) showed the runner is safe but
not what the owner works with: they want several PRs to review at once, and a small review
finding shouldn't cost a rebuild. On 2026-12-09 the runner was set aside for a foreman
running builder agents in parallel (run 11, F27). These five packages make the runner do
what that foreman did by hand. Do them in this order; each is one branch and one PR.

**Status and order (owner, 2026-12-21).** Built in the postmortem's order
(`docs/pilots-postmortem.md`, "Recommendations"):

| Package                               | State                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 4.13 Fix round after a review block   | Built in #128 (dinner test PR 1)                                                                                                                                                                                                                                                                                                                        |
| 4.14 A held card holds its dependents | Built in #128 (`depends_on`, the `blocked` hold class)                                                                                                                                                                                                                                                                                                  |
| 4.15 PR mode for low cards            | Built on `claude/hopeful-lovelace-mqxzmi`: `deliver` in `rachetari.json`, the kit validator and the run plan                                                                                                                                                                                                                                            |
| 4.18 The judge at the end of the run  | Built on `claude/hopeful-lovelace-mqxzmi` (unit tests; a real run is still UNTESTED): `review` in `rachetari.json`, default `per-card` since 2026-12-26                                                                                                                                                                                                 |
| 4.16 Lanes                            | Built (4.16): up to three cards at once, `--lanes 1` for one. Cards that depend on each other or whose files in scope may overlap wait; one queue for git writes and one for deliveries; leftover processes are tracked per card. State stays in one `run.json`. Not built: a dev-server port per agent, and `heavy.mjs` around the runner's own checks |
| 4.17 Stacked cards                    | Built: a card whose parent is an open pull request is built on its branch, measured against it, and always ends as a pull request                                                                                                                                                                                                                       |

- **4.13 Fix round after a review block (F21).**
  - On a blocking verdict, a **fresh** builder gets the card, the diff and the reviewer's
    blocking findings (file:line and the failing command), once. Then a **fresh** reviewer
    reviews the new commit. A second block holds the card.
  - The fix builder may change only the card's files in scope. A finding that needs a file
    outside them holds the card as `stop-and-ask` with the finding as the question.
  - Report and state: `fixRounds` counts both kinds of round, with the reason for each.
  - Check: a fake reviewer that blocks once then approves ends `merged` with one review fix
    round; one that blocks twice ends `held`; an out-of-scope finding ends `stop-and-ask`.
- **4.14 A held card holds its dependents (F23).**
  - Cards carry `depends_on: [T-NNNN, …]` in the front matter (card format 5.4; `/plan`
    already knows the order, see the plan page's "Depends on" column). Missing means none.
  - The loop skips a card whose dependency is held, not run or skipped, and reports it as
    `skipped: depends on T-NNNN (held)`. Independent cards still run.
  - Check: cards A, B (depends on A) and C; A held. B is skipped, C runs.
  - Stop and ask: this changes the card format (a public type in `packages/card`).
- **4.15 PR mode for low cards (F27).**
  - `rachetari.json` gets `deliver: "merge" | "pr"` (default `"merge"`, today's behaviour).
    With `"pr"`, a `low` card that passes review is pushed and opened as a normal (not
    draft) PR into `develop`, as `needs-you` cards are now, and the run continues.
  - The PR body is the card's criteria with evidence, the reviewer's verdict and the
    reviewed commit, so the owner reviews from the PR alone.
  - Check: with `"pr"`, a passing low card ends `pr-opened`, `develop` is untouched, and the
    next card starts.
  - Stop and ask: a new `rachetari.json` field (the kit's validator and docs change too).
- **4.16 Lanes (F13).**
  - Up to `slots` cards at once (machine.json), each in its own worktree with its own
    agents. Cards whose files in scope overlap never run at the same time.
  - One lock for anything that writes `develop` (merge, push), one for test runs (the
    existing `heavy.mjs` lock), one state file per lane under `.rachetari/`, and one report
    merged at the end.
  - Each agent gets a dev-server port from the runner, and the runner kills each agent's
    whole process tree when it finishes (F18, F24).
  - Check: three independent cards on a scratch repo finish with overlapping time ranges;
    two cards with an overlapping file never overlap; no process outlives its card.
  - Stop and ask: `SCOPE.md` rule 3 says one lane by default. Changing that is the owner's
    call, and it should be settled before this package starts.
- **4.17 Stacked cards.**
  - A card whose dependencies are built but not yet merged (`pr-opened`, in PR mode)
    starts from its parent's card branch, with the parent merged in, never rebased. It is
    not blocked waiting for the owner.
  - Its PR targets `develop` (not the parent branch, which isn't deleted on merge in these
    repos, so a PR into it would never reach `develop`). The body's first line names the
    parent PR and says to merge after it. When the parent merges, the runner merges
    `develop` into the child and re-runs its checks.
  - If the parent is changed by a fix round after the child started, the child is
    re-based by merging the parent again, and re-checked.
  - Check: A then B (depends on A) in PR mode: B's branch contains A, B's PR targets
    `develop`, and after A's PR merges, B's diff against `develop` is only B's files.

- **4.18 The judge at the end of the run (owner, 2026-12-21).**
  - `rachetari.json` gets `review: "end" | "per-card"` (default `"end"`). With `"end"`
    the run works in waves. A wave is every card whose dependencies are met. Each card in
    a wave is built and pre-checked (builder, checks, one check fix round), then every
    pre-checked card is reviewed back to back (with the review fix round), then each
    approved card is integrated and delivered. Cards that depended on a delivered card
    form the next wave.
  - Why: the builder of the next card never waits on a reviewer, the owner can look at
    pre-checked branches before the judge runs, and back-to-back reviews reuse one warm
    prompt cache for the reviewer's role file. Once lanes land (4.16), the review batch
    is where they pay most: reviews don't write `develop`.
  - State: a card waiting for its review is saved at step `pre-checked` with its
    worktree, so a crash between the two halves resumes at the review.
  - Check: three cards with `"end"`: all three builders run before the first reviewer;
    one blocked review gets its fix round in the batch; a dependent card waits for the
    next wave.

**Gate 4b** (on WorkStep, the owner's real project): one `rachetari run --go` over a day's
approved cards produces a PR per card, with at least two cards building at once, no card
built on a missing dependency, and a review block fixed in the same run.

### Phase 4c: Patterns taken from other tools (owner, 2026-12-21)

The owner looked at Claude SEO, Archify, Open Design, Coolify, Paperclip, cmux and
cmux-team. Each pattern below is taken as an idea, never as code or a dependency, and
only because it answers a failing the postmortem measured. Order: 4.19 and 4.20 first
(cheap, and they produce the data), then 4.16 as 4.21's queue, then 4.22 and 4.23.

- **4.19 Records and budgets** (from Paperclip's per-agent budgets and audit log;
  postmortem failing 7, "nothing was measured").
  - The runner appends every `RunEvent` to `.rachetari/events.ndjson` (local, not
    committed), with a timestamp. This is the audit log and Phase 7's feed (7.1).
  - On every delivered card (merged or PR opened) the runner appends the card's line to
    `metrics/cards.ndjson` through `scripts/metrics.mjs`'s format: cost and tokens per
    agent, fix rounds, verdict, lines. `mine` stays null. This is dinner-test PR 5.
  - `rachetari.json` `budget.cardUsd`: when a card's agents pass it, the card holds
    (`check` class) and the run goes on.
  - Check: a fake run of two cards writes two metrics lines and an events file whose
    lines parse; a card whose fake agents cost more than `cardUsd` ends held.
- **4.20 Status and notifications** (from cmux's sidebar and needs-input ring; replaces
  most of the shell's job; plan 4.8 and Phase 7, without new views).
  - `rachetari status`: one line per card of the current or last run, from `run.json`
    and `events.ndjson`: id, step, branch, PR, last event, cost. `--watch` redraws on
    change.
  - A notifier reads the events: held, question, run finished or stopped. On Windows a
    toast (PowerShell, no dependency); elsewhere `notify-send` or `osascript` when
    present; optionally a phone push to a private topic URL from `rachetari.json`.
  - Interactive sessions: a Claude Code `Notification` hook calls the same notifier.
  - Check: a fake event stream gives the expected status lines; each event kind reaches
    the notifier once; no notifier present means no error.
  - Then the Electron shell is frozen. After two weeks of runs with `rachetari status`,
    it moves to an archive branch if it wasn't opened.
- **4.21 Work queue and workers** (from cmux-team's idle conductors pulling work; this is
  how 4.16 lanes is built).
  - Cards form a queue. Up to `slots` workers (`machine.json`, at most 3) each take the
    next card whose dependencies are met and whose files in scope don't overlap a running
    card. Builds and reviews run in workers; merges and pushes take one `develop` lock.
  - Prerequisite (see 4.16): machine care tracks roots and leftovers per card.
  - Check: as 4.16.
- **4.22 A design direction before UI cards** (from Open Design; postmortem failing 1).
  - First a trial: Open Design on WorkStep's next UI card, unchanged, outside the runner.
    If it gives a direction the owner keeps, it is the design step and nothing is built.
  - Otherwise: for a day doc with UI work, `/plan` writes two or three static direction
    prototypes under `design/directions/`, using the design skills as text (D-20). The
    owner's pick becomes `DESIGN.md`; UI cards name it under "Skills" and preflight
    refuses a card whose named skill or design file is missing (postmortem rec 2, F25).
  - Check: the owner keeps the direction, and the UI cards built on it pass review
    without a "generic" note.
  - State: built in `/plan` (`plan.mjs look`, `"ui": true` cards, a pick in words) and in
    preflight. The check above, with a real agent, is UNTESTED, and so is the Open Design
    trial.
- **4.23 Checklist lines per kind of repo** (from Claude SEO and Coolify; postmortem
  failing 8).
  - `/setup` adds SEO and AI-search lines to `CHECKLIST.md` for repos that serve a
    website, and offers the Claude SEO plugin there. It writes nothing for other repos.
  - The CD template (3.5) gains a Coolify target only when a repo deploys to one.
  - Check: `/setup`'s smoke test on a web scratch repo adds the lines; on a library
    scratch repo it adds none.
  - State: the lines are built (`kit/setup/website.mjs`). Left out: the Claude SEO plugin
    offer and the Coolify target.

### Phase 5: Planning from a day document

- **5.1 Day doc template, `days/<date>.md`:**
  - The outcome you want: must, should and could.
  - What done means.
  - What not to touch.
  - Decisions you've already made.
  - Today's review budget.
- **5.2 `/plan <doc>`.** Reads the doc plus `DESIGN.md`, `CONSTRAINTS.md`, `CHECKLIST.md`
  and `BACKLOG.md`, and writes **one plan page**:
  - Cards: ≤ 5 files, ≤ 5 criteria, about ≤ 300 lines each.
  - Dependencies.
  - Risk tier, derived from the risk paths.
  - An `Assumptions` section per card.
  - The questions it must ask **before** starting, batched together.
  - Estimated review lines against the budget, and what it cut to fit.

  The runner creates the card branches. No hand-typed setup.

- **5.3 One approval:** "go", or "go except T-3; T-5: <answer>", in the shell or in chat.
  Only approved cards run.
- **5.4 Card format v2:**
  - Frontmatter plus fixed headings, with a zod validator (`rachetari check-card`) that
    `/plan`, the runner and `/done` all run.
  - One shared parser package for the shell and the runner. That removes the class of
    parse bugs (multi-line criteria and questions) and the rules duplicated in
    `answer.ts` and `parse.ts`.
- **5.5 Role-file rules** (from the Karpathy guidelines and pstack):
  - Assumptions confirmed before any code.
  - Write the least code that meets the criteria; log a simpler option under Decisions.
  - Bug cards start with a test that fails.
  - Drafters flag a simpler alternative.
  - Rigor scales with the size of the change; wording-only cards skip review.
  - A verdict covers one commit.
  - Missing evidence is a gap, not a pass.
  - From T-0071: park only what's outside the card's scope, and reviewers judge what a fix
    broke nearby.
- **5.6 Fast lane** (0.6: "slow and inefficient for even basic changes"). The rule is in
  `SCOPE.md`, "The fast lane":
  - You give a one-line request.
  - The runner writes a minimal card itself (title, best-guess files, one criterion:
    checks pass).
  - Then build, local checks, a short review (one reviewer, diff only), merge.
  - It escalates to a normal card when it goes past about 50 lines or 2 files, or touches
    a risk path.

  Done when five basic changes each take ≤ 15 min end to end with ≤ 2 min of your
  attention.

**Gate 5:** on a scratch repo, a day doc becomes an approved plan in ≤ 10 min of your
time, and ≥ 80% of its cards run without a question. The fast lane meets 5.6's target.

### Phase 6: Review packet, release train, drift control

- **6.1 Review packet as the PR body,** written by the runner:
  - What and why, in 5 lines.
  - Decisions made for you.
  - Risky hunks first (risk paths, then the largest).
  - Each criterion → its test or command → its result.
  - The reviewer's verdict and the commit it covers.
  - Cost and time.
  - The parts of the map the card touched, so you see where the change sits before reading
    the diff. Floorplan's "Recent work" view shows each changed part, with a note on why.
- **6.2 Run digest** `days/<date>-report.md`:
  - Cards ordered by risk, and what to read first.
  - Open questions.
  - Metrics against the targets.
- **6.3 Release train.**
  1. `rachetari release` opens `develop` → `staging`, with a changelog built from the
     cards.
  2. Staging runs the full CI and deploys to staging.
  3. You check it, then merge `staging` → `main`.
  4. A tag `vYYYY.MM.DD` triggers the production deploy.
  5. Hotfixes go `hotfix/*` → `main`, then are merged back into `staging` and `develop`.
- **6.4 Drift control** (so a project never needs a rewrite):
  - `/setup` re-runs weekly: checklist and stage.
  - The boundary, complexity, dead-code (knip) and deslop checks stay on.
  - 1 card in 5 goes to the worst failing checklist line or a parked refactor.
  - `DECISIONS.md` stays current.

**Gate 6:** one full release on a scratch repo, `develop` → `staging` → `main`, tagged,
within the CI budget.

### Phase 7: The shell overhaul

The shell read only what card branches had committed, so during a real run it said nothing
was running and nothing waited on the owner. The look is the owner's pick (D-26), and
`DESIGN.md` has its rules. One PR each, in this order, each after pictures of the real app:

- **7.1 Read the run.** Planned cards and `.rachetari/run.json` and `events.ndjson` on Now
  and Cards. Check: a step shows within 2 s; a run that went quiet isn't shown as alive.
- **7.2 The new Now.** One card at the top, the board under it, the checklist's areas
  always in sight; Home, Tasks and Checklist become All repos, Cards and Health. A card's
  saved pictures show beside it. Check: no contrast failure on any screen in either theme.
- **7.3 Answer a builder's question.** Now writes it into `.rachetari/questions.md`, with
  any more files the card may change. "Yes" and "No" only fill the form in, and "Save
  answer" writes it. There is no diff first: the form is all that's written, nothing is
  committed, and it can be changed until the run is resumed. Check: a question answered
  without a terminal.
- **7.3b Colour on every screen.** Each opens on the colour of its state and one sentence
  that says it; rows take the colour of theirs. Check: `e2e/screens.e2e.ts`, both themes.
- **7.4 Start and resume a run.** The plan is shown first and a second click starts it,
  or shows the new plan if a card changed in between. The shell runs `rachetari run` itself,
  as a process of its own, so a run outlives the window; it refuses a second one, stops one
  it started, and shows a run whose process is gone as stopped.
  Check: a run finished without a terminal.
- **Pause:** the owner uses it for a week, and that decides what comes next: watching files
  instead of polling git, an installed app, and which views to cut.

The shell never merges a PR or marks one ready.

**Gate 7:** during a run, every step shows within 2 s, and nothing is left showing
"running" after a crash.

### Phase 8: Full audit of Rachetari with its own process (first self-use)

- **8.1** Run `/setup` v2 on Rachetari as if it were new. Diff the result against what's
  here: CI, checklist, `DESIGN.md`, `CONSTRAINTS.md`, branches, worktrees.
- **8.2 Audit against its own guidelines:**
  - Every checklist line.
  - A read-only pass of the `CONSTRAINTS.md` Slop list over the codebase.
  - Boundaries, complexity, knip, `pnpm audit`, docs truth.
  - The floorplan map's parts and flows against `DESIGN.md` and the boundary rules:
    anything the map shows that the docs don't describe is a finding.
  - **Triage of the 173 backlog lines**: fix, queue or delete.
- **8.3** The findings become a day doc, then `/plan`, then cards the runner works within
  the review budget. Run `SCOPE.md`'s done tests here:
  - Day: 6 cards, your minutes logged.
  - Handoff: laptop to PC.
  - Night: 3 cards, then 6.
- **8.4 Kit vs plain:** these cards' metrics against the refit work packages of similar
  size (Phase 2).

**Gate 8 (go or no-go for other projects):**

- ≤ 10 min of your attention per card.
- ≤ 45 min of review per run.
- No open questions in merged cards.
- Cost per card ≤ the target.
- PR CI within budget.

If it misses, fix the gaps before Phase 9.

### Phase 9: First new project

`/setup`, then a day doc, then a week of day runs, then nights capped at your review
budget. Run the **`/advisor` A/B** here: 6 cards with a Sonnet builder, 6 with a Sonnet
builder and Opus advisor (advisor only on fresh builders, about 2 calls per card). Keep
the advisor only if reviewer blocks and fix rounds drop by more than its cost.

---

## 5. Deliberately not in this plan

- **The Agent SDK runner:** it needs API billing (Phase 4).
- **More than 3 lanes,** army mode, Managed Agents.
- **A merge queue:** GitHub offers it only for organisation-owned repos.
- **An AI approval that merges to `staging` or `main`.**
- **New shell views,** before 7.4 has data.
- **Sharing the prompt cache between agents:** ~98% of the pilot night's input was
  already cache reads.

## 6. Risks

| Risk                                                                   | Mitigation                                                                                            |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A vague day doc gives vague cards and many holds                       | The template (5.1), questions asked before starting (5.2), plan approval                              |
| The reviewer misses about half of known defects (`SCOPE.md`, Recorded) | Risk paths are always `needs-you`; your review is a gate before `staging`; post-merge defects tracked |
| The pilot night made product, PII and auth decisions for you           | Risk paths can't run unattended; a card with an open question can't merge                             |
| Restarts and the Dev Drive detaching                                   | Preflight (4.1), state file and resume (4.5), report written per merge                                |
| Usage limits mid-run                                                   | A clean stop (4.3); review budget caps keep runs small                                                |
| The tool grows instead of the product (Rivetari's history)             | `SCOPE.md` rule 1; tool work ≤ 1 card in 4; the freeze until Phase 8                                  |
| Native Windows can't sandbox                                           | Scoped credentials (0.7a), WSL2 or cloud sessions (0.7b, 0.7c)                                        |

## 7. Where to look

| Question                      | File                                                            |
| ----------------------------- | --------------------------------------------------------------- |
| Today's state and numbers     | `STATUS-2026-12-02.md` (untracked, repo root)                   |
| Night mode as first specified | `SCOPE.md`, "Night mode"                                        |
| The line's current rules      | `docs/archive/queue-2026-11-25.md`, `docs/archive/agents/*.md`  |
| What the pilot night taught   | `breathband-console/nights/2026-11-26.md`                       |
| Kit templates                 | `kit/setup/`                                                    |
| Shell refresh code            | `apps/desktop/src/main/engine/fetch-loop.ts`, `ci.ts`, `now.ts` |
| CI                            | `.github/workflows/ci.yml`                                      |
| Why floorplan was shelved     | `SHELVED.md` S-05, issue #9; the Map tab in `engine/map.ts`     |
