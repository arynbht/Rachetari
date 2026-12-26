# CI template

What `/setup` writes for CI, and the minutes it prints (refit plan section 3 "CI (cheap
by default)", work package 3.4). Run it with
`node ${CLAUDE_SKILL_DIR}/ci-template.mjs [repo dir] [--dry-run] [--minutes <n>] [--prs-per-day <n>]`.

## What it writes

- The stack comes from the repo's manifest: `package.json` (pnpm, yarn or npm, from the
  lockfile), `pyproject.toml` / `requirements.txt`, `go.mod`, `Cargo.toml`. First match
  wins. No match: nothing is written, exit code 1.
- The file is `.github/workflows/ci.kit.yml` when the repo already has a workflow, and
  `.github/workflows/ci.yml` when it has none. It never overwrites either; a kit file that
  exists is left as it is. Compare with the repo's own workflow and merge by hand.
- Node steps are only for the scripts the repo has (`lint`, `typecheck`, `test`, `format`,
  `boundaries`), then `build` when `package.json` has a build script. A pnpm workspace tests only the packages a PR touches
  (`--filter "...[origin/<base>]"`) and everything on a push.

## What the workflow does

One Ubuntu job named `ci`, the only required check:

| Event                       | Result                                                      |
| --------------------------- | ----------------------------------------------------------- |
| Push to a draft PR          | Nothing (the job is skipped)                                |
| Ready PR, or push to one    | Secret scan, code scan, install, package scan, lint, typecheck, tests, build |
| Docs-only PR                | Secret scan only                                            |
| Push to develop/staging/main | The same job; docs-only pushes run nothing (`paths-ignore`) |
| Label `e2e` on a PR         | An `e2e` job, only when `package.json` has `test:e2e`       |

The workflow's `permissions:` are `contents: read` and `pull-requests: read`. The second
is for the secret scan: gitleaks-action lists a PR's commits through the API and fails
with 403 "Resource not accessible by integration" on private repos without it.

Every workflow has a cancel-in-progress concurrency group for PRs, `timeout-minutes` on
the job (10) and on install (8), and a dependency cache (setup-node, setup-python,
setup-go or `actions/cache` for cargo). A Node repo with no lockfile gets a plain install and no
cache, which both need one: run `/setup` again after committing a lockfile.

## The three scans

They are part of the safety floor, so each one fails the job:

- **Secrets:** gitleaks reads every commit of the PR.
- **Code:** semgrep with `.github/semgrep.yml`, which this script writes from
  `templates/semgrep.yml` when the repo has none. Its rules are named after the attacks in
  `attacks.md`. A finding that is safe gets `nosemgrep: <rule>` and the reason.
- **Packages:** the stack's own audit (`npm audit`, `pnpm audit`, `yarn audit`, `pip-audit`,
  `govulncheck`, `cargo audit`). Node fails on high and critical holes in packages that
  ship; the others fail on any known hole. A hole published today can fail a PR that didn't
  cause it: update the package, or say in the workflow why it can wait.

## What it leaves out, on purpose

- Windows and macOS legs, the nightly and the staging full matrix: add them only when the
  repo ships on those systems. The template is the cheap default.
- `ci` is one job, not an aggregator over several, so the e2e job is not a required check.
- Python, Go and Rust steps are plain defaults (ruff and pytest, vet and test, clippy and
  test). Adjust them to the repo.

## Pins

Actions are pinned by commit SHA where this repo's own `ci.yml` pins them (checkout,
pnpm, setup-node, cache, gitleaks). `actions/setup-python@v5` and `actions/setup-go@v5` are
pinned by tag only. The secret scan is gitleaks; an organisation-owned repo needs a
`GITLEAKS_LICENSE` secret.

## The minutes it prints

At 2 PRs a day for 30 days, three runs a PR (the ready run, one fix-up push, one run on
develop after the merge) at 4 billed minutes a run: 720 Linux minutes a month, $4.32, 36%
of the Free plan's $12 (about 2,000 Linux minutes at $0.006). The plan's target is 60% or
less. `--minutes` and `--prs-per-day` change the inputs. It is an estimate: measure the
real figure with `node scripts/ci-minutes.mjs <owner/repo>`. Public repos and self-hosted
runners are free.

## Wiring into `/setup`

`SKILL.md` runs it in every setup, as part of "The safety floor".
