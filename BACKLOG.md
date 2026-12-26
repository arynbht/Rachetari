# Backlog

Three lists. I order "Next up". Sessions only ever append to "Parked".

## Next up

Ordered. The top line becomes the next `CARD.md`.

1. 2026-12-21 [product] In a pnpm workspace a card worktree's linked `node_modules/@scope/pkg` points at the main checkout's copy, so a card that changes package A is checked against the old A when package B imports it · seen on the full-stack runner work · `packages/runner/src/pipeline/link-deps.ts`
2. 2026-12-25 [product] The stranger test reads Supabase only (not Firebase) and tries limits on sign-in and the AI address only, not on codes, sign-up or email · seen on the stranger test · `packages/cli/src/commands/stranger/checks`
3. 2026-12-21 [product] The desktop reads cards with its own parser (now v1 and v2) instead of `@arynbht/rachetari-card`; switching it is a new workspace dependency for the desktop, so it needs the owner · seen on review step 2 · `apps/desktop/src/main/kit/parse.ts`
4. 2026-12-25 [debt] Split `runLoop` (426 lines of code, about 28 functions nested in it) into named steps that share an explicit run context, after the first real `rachetari run` has passed; pin today's behaviour with the run-loop tests first, and undo the moves made only to fit the file limit (`loop-helpers.ts`, `run-config.ts`) where they don't stand on their own (owner: "park the runLoop split") · `packages/runner/src/loop/run-loop.ts`

## Parked

Anything noticed while working on something else. One line, no fixing.
Format: `- YYYY-MM-DD [product|tool|checklist] <what> · seen on T-NNNN · <file or command>`

- 2026-12-26 [tool] The one-test-run guard refuses a command that only mentions vitest (a commit message) while another session's command line does too · seen on the installer work · `.claude/hooks/guard-commands.mjs`
- 2026-12-26 [product] The stranger test takes any error from Supabase (a 500 or 429 too) for a refusal, so a database that is down reads as "held" · seen on the stranger limits work · `packages/cli/src/commands/stranger/checks/database.ts`
