# Metrics records

Two append-only files, one JSON object per line (NDJSON), written by
`scripts/metrics.mjs` (refit plan, work package 2.1):

- `cards.ndjson`: one line per merged card.
- `refit.ndjson`: one line per refit work package (plan section 1).

`.gitattributes` merges `metrics/*.ndjson` by union, so lines appended on
different branches never conflict. Never edit or delete a line: a correction is
a new line with the same `kind` and `id`, and readers keep the last one by
`recorded`.

## When a line is written

- **Card:** after the owner merges it, by the owner or a session:
  `node scripts/metrics.mjs card <id> --pr <n> --mine <min> --agent builder=b.json --agent inspector=i.json --fix-rounds <n> --verdict pass --ci-minutes <n>`
- **Refit work package:** by its session as the PR's last commit:
  `node scripts/metrics.mjs refit <wp> --pr <n> --start <when the session began> --agent session=<usd from /cost> --map yes|no --check "<command>"...`
  (`--start` because the first commit comes late in a session; `end` is then
  the time the line was written, not the merge.) `mine` stays
  null unless the owner adds a correction line.

No CI job, hook or agent writes these lines here.

**The runner's own lines stay local** (refit 4.19, owner 2026-12-21). `rachetari run`
appends one line per delivered card, merged or PR opened, to
`.rachetari/metrics/cards.ndjson` on the machine that ran it. It also appends every runner
event, with its time, to `.rachetari/events.ndjson`. Both are git-ignored and never
committed. If each PR branch carried its own line, every PR would edit the same file, and
GitHub's merge button ignores `merge=union`, so they would conflict. Those lines add
`outcome` (`merged` or `pr-opened`) and `run` (the run id); `files`, `reviewable_lines`
and `ci_minutes` are null. Read them with
`node scripts/report-week.mjs --metrics .rachetari/metrics`.

## Record format, version 1

Unknown values are `null`, never left out, so a reader can tell "not recorded"
from zero.

| Field              | Type            | Both kinds | Meaning                                                                                                                                                                                                       |
| ------------------ | --------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v`                | number          | yes        | Record format version: `1`.                                                                                                                                                                                   |
| `kind`             | `card`\|`refit` | yes        | Which file the line belongs to.                                                                                                                                                                               |
| `id`               | string          | yes        | Card id (`T-0045`) or work package (`2.1`).                                                                                                                                                                   |
| `pr`               | number\|null    | yes        | PR number in this repo (or `--repo`).                                                                                                                                                                         |
| `start`            | ISO time        | yes        | When work began: `--start`, else the PR's first commit.                                                                                                                                                       |
| `end`              | ISO time        | yes        | When it ended: `--end`, else the PR's merge time, else when written.                                                                                                                                          |
| `mine`             | number\|null    | yes        | The owner's minutes on it (`--mine`).                                                                                                                                                                         |
| `cost_usd`         | number\|null    | yes        | Total API-equivalent dollars: `--cost`, else the sum of `agents`.                                                                                                                                             |
| `agents`           | object          | yes        | Per agent or session name: `{ "cost_usd": number, "usage": object\|null }`. `usage` is `claude -p --output-format json`'s `usage` as printed (`input_tokens`, `output_tokens`, `cache_*`); null from `/cost`. |
| `files`            | number\|null    | yes        | Files changed.                                                                                                                                                                                                |
| `lines`            | number\|null    | yes        | Lines added plus deleted.                                                                                                                                                                                     |
| `reviewable_lines` | number\|null    | yes        | `lines` without lockfiles, JSON/NDJSON, Markdown, seeds and cards (section 2's review-load count).                                                                                                            |
| `ci_minutes`       | number\|null    | yes        | Billed CI minutes for the PR, e.g. from `node scripts/ci-minutes.mjs <repo> --run <id>`.                                                                                                                      |
| `checks`           | string[]        | yes        | Checks that were run (command, and result if short).                                                                                                                                                          |
| `fix_rounds`       | number\|null    | card       | Rounds of fixes after the first review.                                                                                                                                                                       |
| `verdict`          | string\|null    | card       | The fresh reviewer's verdict (`pass`, `block`).                                                                                                                                                               |
| `map`              | `yes`\|`no`     | refit      | Whether the session used `node floorplan/query.mjs` (work package 2.4).                                                                                                                                       |
| `recorded`         | ISO time        | yes        | When the line was written.                                                                                                                                                                                    |

**Post-merge defects** are not a field: a fix commit carries a
`Fixes-card: <id>` trailer, and the report counts those from `git log` when it
runs, so earlier lines never need rewriting.
