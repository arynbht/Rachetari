# Free-memory limits

Check free memory before starting a builder, a parallel session or a test run:
`(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB` gives free GB. Also
watch `FreeVirtualMemory`, the commit headroom.

- Under 4 GB free: at most 2 builders (or parallel sessions) at once.
- Under 2 GB free: start no new work, and tell the owner.
- When memory is short, find what is using it and report one table: builders, test runs,
  the live shell in dev mode, and leftover node, electron, git or grep processes. Kill
  nothing of the owner's without asking.

Enforced for `rachetari run` by its preflight free-RAM check; nothing enforces it in a
session.

Why: on 2026-11-25 the line ran more than the machine could hold. The cause seen then was
an orphaned `grep -o` over a session transcript holding about 25.8 GB.
