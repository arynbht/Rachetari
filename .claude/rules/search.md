# Bounded searches

- No regex with large repeat counts, such as `.{0,1500}`. Keep any `{m,n}` small (two
  digits at most), and prefer a plain substring.
- Search with the Grep and Glob tools or `rg`, never a bare `grep -r` or a `grep` over a
  whole tree.
- Never search `node_modules/`, `.claude/worktrees/`, `.scratch/`, other worktrees, or
  Claude session transcripts (`*.jsonl` under `~/.claude`).
- In this repo, look things up with `node floorplan/query.mjs` before searching the code,
  when the map exists.

Enforced by `.claude/hooks/guard-commands.mjs`: it refuses a recursive `grep` and a search
with a repeat count of 100 or more.

Why: on 2026-11-25 one `grep -o` with `{0,1500}` on both sides of a match, run over a
session transcript and left orphaned, held 25.8 GB and starved the machine.
