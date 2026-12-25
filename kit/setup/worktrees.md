# Worktree layout and ignore entries

`/setup` sets up where worktrees live with `node ${CLAUDE_SKILL_DIR}/worktrees.mjs`
(refit plan section 3, "Worktrees", work package 3.3).

## Layout

- A card's worktree is the sibling folder `<repo>.wt/<card-id>`, never inside the repo,
  where vitest, eslint, tsc and search would pick it up.
  `node worktrees.mjs --path <card-id>` prints the path.
  `<repo>` is the main repo's folder: run from a linked worktree, the script still names
  the sibling after the main repo (from `git rev-parse --git-common-dir`), not after the
  worktree's own folder.
  Create it with `git worktree add <that path> -b <branch> <base>`.
- The registry is `git worktree list`, never paths typed by hand.
- The runner (4.4) creates and removes worktrees; this script only fixes the layout.

## Ignore entries

Claude Code's own `.claude/worktrees/` goes in the ignore lists of prettier, eslint and
vitest.

- `.prettierignore` (when the repo uses prettier) and a legacy `.eslintignore` (when one
  exists): the line `.claude/worktrees/` is appended if missing. Nothing else changes.
- `eslint.config.*` and `vitest.config.*` are code, so the script never edits them. If one
  doesn't mention `.claude/worktrees`, the script prints a failing `hygiene` checklist
  line naming it, and exits 1. The owner adds the entry (eslint: `ignores`; vitest:
  `test.exclude`).
- `.gitignore`: the line `.rachetari/` is appended if missing (or the file is created). It
  holds the runner's state (`run.json`, reports, questions) and is never committed (trial
  F7).
- Re-runs change nothing once the entries are there. `--dry-run` writes nothing.

Exit codes: 0 all in place; 1 in place except what the checklist line names; 2 stopped.
