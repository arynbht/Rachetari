# Branches and rulesets

`/setup` sets up the repo's long-lived branches with
`node ${CLAUDE_SKILL_DIR}/branches.mjs` (refit plan section 3, "Branches", work package
3.2). It acts on GitHub, so `/setup` runs it with `--dry-run` first and applies it only on
the owner's yes.

## Branches

- `develop` and, when `rachetari.json` has `branches.staging: true` (the default),
  `staging` are created from the production branch when they are missing.
- The production branch is `main`, else `master`, else origin's default branch, as long
  as that isn't `develop` or `staging` (an owner may make `develop` the default).
- With a remote, the branches are created on origin, from origin's tip of `main`. Without
  one, they are created locally. An origin with no `main` yet gets nothing: push the first
  commit, then run `/setup` again.
- A branch that is already there is never moved, reset or deleted.

## Rulesets

Two rulesets, applied through `gh api` and found again by name on a re-run:

| Name                                   | Branches                          | Rules                                                     |
| -------------------------------------- | --------------------------------- | --------------------------------------------------------- |
| `rachetari: no deletion or force-push` | `main`, `staging`, `develop`      | No deletion, no force-push                                |
| `rachetari: PR and green ci`           | `main`, `staging`                 | Changes only by a PR (no approval needed), and a green `ci` |

- `staging` is left out of both when the repo doesn't use it.
- `ci` is the one aggregator job section 3's CI template (3.4) adds. Until the repo has
  a check named `ci`, a PR into `main` or `staging` can't merge.
- A ruleset with the kit's name is left as it is, even if you changed it. Delete it on
  GitHub to have the next `/setup` apply the kit's again.
- No bypass list: the owner merges into `main` and `staging` by PR too.

## Where GitHub doesn't enforce them

GitHub enforces rulesets on public repos, and on private repos only on a paid plan. The
script applies nothing, and says why, when:

- there is no remote, or origin isn't on GitHub;
- `gh` can't read the repo (not installed, not signed in, no access);
- the repo is private and its owner's plan is GitHub Free (read from `gh api user` or
  `gh api orgs/<org>`; when the plan can't be read, it tries);
- GitHub refuses a ruleset (for example HTTP 403).

The fallback is section 3's: the local guard hook (refit 1.5) and the runner refusing to
push to those branches. Neither is set up by `/setup` yet: the hook is only in
Rachetari's own `.claude/`, and the runner is Phase 4. Until then the failing checklist
line is the record of the gap.

## Output

One line per branch and ruleset, then a `checklist (hygiene):` line for `CHECKLIST.md`'s
`repo.branch-protection` line: `[x]` when the rulesets are in place, `[ ]` naming the gap
when they aren't, and `[ ] unchecked:` on a dry run. Exit code 0: all in place; 1: in
place except the gap the checklist line names; 2: stopped (not a git repo, or git
refused), with the reason.
