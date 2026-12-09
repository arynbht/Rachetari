# WorkStep trial: what the first real runs showed

First real use of the refit on a real project (WorkStep, a Vite and React workout app,
repo `arynbht/WorkStep`). Day runs only, one card at a time, supervised. Started 2026-12-08.
This file is the record; add to it as the trial goes on. Status key: **fixed** (merged or in
an open PR), **workaround** (WorkStep carries a local fix), **parked** (in `BACKLOG.md`),
**note** (not a Rachetari defect).

## Run log

| # | What ran | Result | Spend | Cause and fix |
|---|---|---|---|---|
| 1 | T-0010 | held at preflight | $0 | the runner's own `.rachetari/` showed as an uncommitted change (F5) |
| 2 | T-0010 | crashed at the builder | $0 | no `.claude/agents/builder.md` in the repo (F6) |
| 3 | T-0010 | built, checks failed twice, held | $0.50 | no `node_modules` in the card worktree (F8), and the card's own file flagged by the scope check (F9) |
| 4 | T-0010 | refused at preflight | $0 | free RAM 2.4 GB against an assumed 3 GB per agent (F10) |
| 5 | T-0010 | **merged**, review approved | $1.13 | about 12 minutes; builder $0.41, reviewer $0.73; cleanup failed on a stray dev server (F11) |
| 6 | T-0011 to T-0014 | T-0011 held on scope; run stopped | about $0.76 | builder saved screenshot evidence outside Files in scope (F16) |
| 7 | T-0011 to T-0014 | T-0011 blocked by the reviewer; run stopped | about $1.02 | one real bug found, three findings the card could not satisfy (F16, F17) |
| 8 | T-0011 to T-0014 | T-0011 **merged**; T-0012 blocked (scope gap in Plan.tsx); T-0013 approved but not pushed because the owner merged a PR mid-run; stopped | about $2.9 | F21, and a merge during a run makes the push guard refuse (correctly) |
| 9 | T-0012 to T-0014 | T-0012 blocked again (overlay faking a 44px target) | in progress | F22 |

Rachetari PRs from the trial: #123 (4.11) and #124 (4.12). WorkStep PRs: #1 to #9.

## Findings

| ID | Finding | Where | Status |
|---|---|---|---|
| F1 | Node refuses to spawn `.cmd` files without a shell (EINVAL, Node 22.23): every `pnpm.cmd` and `npm.cmd` check failed on Windows | `pipeline/process.ts` | fixed, #123 |
| F2 | An empty check command counted as a failure, and the kit validator rejected `lint: []` | `checks.ts`, `kit/setup/rachetari-json.mjs` | fixed, #123 (one existing test changed with owner sign-off) |
| F3 | The built-in builder allowlist names pnpm and not npm, so npm repos need `agentPermissions` by hand | `permissions.ts` | documented, #123 |
| F4 | `agentPermissions.<role>.allowedTools` replaces the built-in list, though the docs say "extra"; a config that only adds `npm` silently removes Edit, Write, git and node | `permissions.ts` | workaround (WorkStep PR 5 lists the full set), parked |
| F5 | The runner's `.rachetari/` state folder made the clean-checkout preflight hold every later card | preflight clean-checkout | fixed, #124 |
| F6 | `/setup` does not install the runner's role files (`.claude/agents/builder.md`, `reviewer.md`); Rachetari's own role files are for the manual line and are wrong for the runner | `kit/setup` | workaround (WorkStep PR 6), parked |
| F7 | `/setup` does not add `.rachetari/` to a target repo's ignore file | `kit/setup` | parked |
| F8 | A fresh card worktree has no `node_modules`, so every check failed | `run-card.ts` | fixed, #124 (junction link, never installs) |
| F9 | The scope check flagged the card's own file, which the builder must write into | `checks.ts`, `diff.ts` | fixed, #124 |
| F10 | The preflight RAM guard uses the kit's assumed 3 GB per agent, not a measurement, and refused at 2.4 GB free on a 13.9 GB laptop | `preflight/checks.ts`, `kit/setup/baseline.mjs` | note: baseline should measure; not parked yet |
| F11 | Agents start dev servers for their checks and leave them running; one held a card worktree and blocked cleanup | agent behaviour, `cleanupMerged` | parked |
| F12 | The run summary reports "0 line(s)" for a merged card that added 250 lines | `packages/cli/src/run.ts` | parked |
| F13 | Cards run strictly one at a time; no concurrent workers, no merge lock | runner loop | parked |
| F14 | After stopping a run, `.rachetari/run.json` stays and blocks the next run ("use --resume or delete") | runner state | note: a stopped run should clear or mark its state |
| F15 | A held card leaves its worktree and branch behind; the next run needs a manual cleanup | runner | note: offer a `discard` command or clean on re-run |
| F16 | Card-authoring flaws (planner side): a card's Files in scope missed its evidence paths, and an acceptance criterion (all targets at 44 px) could not be met by a card whose job was tokens, because the harness exits 1 on any FAIL and the old UI has 40 px controls | `/plan` guidance | note: `/plan` should check each criterion against what the card may change, and against how its check command behaves on today's code |
| F17 | The reviewer works as designed: it ran the harness and caught a real bug (`.rir` overrode the 16 px input floor) | reviewer role | positive |
| F18 | Orphaned processes (a builder's `claude` and its Vite server) survive when a run is stopped | Windows process cleanup | note: stop the whole process tree on interrupt |
| F19 | The shell in dev mode (`electron-vite dev` plus Electron) is heavy for a 13.9 GB laptop; not measured | `apps/desktop` | parked |
| F20 | WorkStep's own `store.test.ts` fails between 23:00 and 24:00 UTC (the idle-expiry test crosses midnight) | WorkStep | note: not Rachetari; WorkStep BACKLOG |
| F21 | **A review block has no fix round.** A card gets one fix round for failed checks, but when the reviewer blocks, the card is held and must be rebuilt from scratch. In this trial three of four holds after T-0010 were review blocks with small, specific, correct findings (a CSS override, a scope gap, an overlay that fakes a target size). Each cost a full rebuild and an owner merge | `run-card.ts` | **proposal:** on a blocking verdict, give a fresh builder the findings once, then re-review; hold only if it blocks again |
| F22 | A builder can satisfy a check by gaming it (a `::after` overlay to enlarge the touch area without changing the measured size); only the reviewer running the same check caught it | builder role | note: the reviewer is the guard here, keep it |
## What worked on first contact

- A real `claude -p` spawn on Windows, the permission flags, and the `.cmd` fix.
- Fresh builder and fresh reviewer per card; the reviewer found a real defect.
- The builder marked unrun work UNTESTED and raised blocking questions in the card instead of guessing.
- Preflight guards (clean checkout, RAM, review budget, approved card) all refused for good reasons.
- Local merge and push of `develop` for a low-risk card.

## Lessons for the next trial

1. Run the first real card with the cheapest possible change before the real work.
2. Plan cards against the real behaviour of their check commands, not just the spec.
3. Install the role files, the `.rachetari/` ignore and the dependency link as part of `/setup`.
4. One card at a time is slow (about 12 to 15 minutes each); concurrency is the next speed lever.
