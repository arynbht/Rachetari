# `machine.json` and the heavy lock

Optional: without this file the runner takes up to three cards at once, while the CPU is
under 80% and 2 GB of RAM is free (4 GB for a third card). With it, `slots` can only lower
that: a run never takes more than three.

Per-device settings: how many agents this machine runs while CPU and RAM stay under
80%, and how many Vitest workers each test run gets (refit plan section 3, work
package 3.6). The file is `~/.rachetari/machine.json`, never committed; the repo's
committed settings are in `rachetari.json` instead. `RACHETARI_HOME` moves the
`~/.rachetari` folder.

The baseline writes that file **outside the repo**, in the user's home folder. `/setup`
must say so in its report (the path and that nothing of it is committed). `--help` prints
the options.

## `rachetari baseline`

```sh
node ${CLAUDE_SKILL_DIR}/baseline.mjs [--if-missing] [--workload "<command>"] [--idle-ms <n>] [--dry-run]
```

It samples the CPU at idle (`--idle-ms`, default 3000) and reads total and free RAM,
then writes `machine.json`. CPU comes from two `os.cpus()` samples on every platform,
because `os.loadavg()` is always 0 on Windows.

- `--workload "<command>"` measures one agent's real load: it runs the command under
  the heavy lock and keeps the peak CPU and RAM above idle. A good workload is the
  repo's test run. Without it, one agent is assumed to be two cores and 3 GB.
- `--if-missing` leaves an existing `machine.json` alone. `/setup` runs it this way.
- Re-run it with nothing else open after the machine changes: idle that isn't idle
  gives fewer slots. It warns when idle CPU is over 30% or free RAM under 20%.

Exit: 0 written or left alone; 1 the workload failed, nothing written; 2 bad
arguments or a newer format (left alone); 3 the heavy lock wasn't free.

## Format, version 1

```json
{
  "version": 1,
  "measured": "2026-12-03T18:00:00.000Z",
  "platform": "win32",
  "cores": 16,
  "ramGb": 31.9,
  "idle": { "cpuPercent": 8, "freeRamGb": 20.5 },
  "agent": { "cpuPercent": 13, "ramGb": 3, "workload": null },
  "limitPercent": 80,
  "slots": 4,
  "fits": true,
  "vitest": { "maxWorkers": 2 }
}
```

| Key                 | Meaning                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `version`           | Format of this file. A kit that reads a higher number leaves the file alone.                      |
| `measured`          | When the baseline ran.                                                                            |
| `platform`          | `os.platform()`.                                                                                  |
| `cores`             | Logical cores.                                                                                    |
| `ramGb`             | Total RAM the OS sees.                                                                            |
| `idle.cpuPercent`   | CPU busy at idle, all cores.                                                                      |
| `idle.freeRamGb`    | Free RAM at idle.                                                                                 |
| `agent.cpuPercent`  | One agent's peak CPU above idle, all cores.                                                       |
| `agent.ramGb`       | One agent's peak RAM above idle.                                                                  |
| `agent.workload`    | The command measured, or `null` when the agent's load is the assumed two cores and 3 GB.          |
| `limitPercent`      | The ceiling slots keep CPU and RAM under: 80.                                                     |
| `slots`             | Agents that fit under the ceiling for both CPU and RAM, at least 1. The runner's slot count.      |
| `fits`              | `false` when even one agent goes over the ceiling at this idle load; `slots` is then 1 anyway.   |
| `vitest.maxWorkers` | Workers per test run: the cores free under the ceiling at idle, shared by the slots, at least 1. |

## The heavy lock

Heavy commands, a test run or a build, take one lock per machine,
`~/.rachetari/heavy.lock`, so only one runs at a time across every session, worktree
and builder (the one-test-run rule). Run them through the wrapper:

```sh
node ${CLAUDE_SKILL_DIR}/heavy.mjs [--wait <minutes>] -- pnpm test
```

- It waits for the lock up to `--wait` minutes (default 30), saying once who holds it,
  then runs the command and releases the lock when it exits. Exit: the command's code;
  3 when the lock wasn't free in time.
- It sets `VITEST_MAX_THREADS` and `VITEST_MAX_FORKS` to `vitest.maxWorkers`, and the
  minimums to 1, so Vitest's worker count comes from `machine.json` without any change
  to the repo's Vitest config. If any of those is already set, it leaves all four alone.
- A lock whose process has exited is stale and taken over. A command run under the
  lock gets `RACHETARI_HEAVY_LOCK` set, so a heavy command it starts runs at once
  instead of waiting on its own parent.
- The baseline's `--workload` runs under the same lock.
