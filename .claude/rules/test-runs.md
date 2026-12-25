# One test run at a time

Only one full test run (`pnpm test`, `vitest run`) runs on this machine at a time, across
every session, builder and worktree.

- Before starting one, check that none is running:
  `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object CommandLine -match 'vitest'`.
  If one is, do everything else first, then wait for it to finish. Never kill another
  session's run.
- When a coordinator (the foreman) hands out a test lock, run tests only while you hold it.
- Run one test file or one package instead of the whole suite when that shows the change.
- Keep test output short: the failing tests and the tail only.

Enforced by `.claude/hooks/guard-commands.mjs`: it refuses a vitest start while another
vitest process is running.

Why: on 2026-11-25 parallel test runs plus a stray process left under 1 GB of 32 GB free;
a 20-run test loop stalled and its evidence was lost.
