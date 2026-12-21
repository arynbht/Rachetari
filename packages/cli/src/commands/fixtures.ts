// Test fixtures for the run and check-card commands.
export const card = (id: string, status = "ready", risk = "low"): string => `---
format: 2
id: ${id}
status: ${status}
risk: ${risk}
branch: card/${id}
held_by: nobody
created: 2026-12-08
source: prompt
---
# ${id} · feat(x): do the thing

## Why

It is missing.

## Assumptions

- none

## Acceptance criteria

- [ ] A1: Works · check: \`pnpm test\`

## Files in scope

- \`src/a.ts\`

## Out of scope

- Other things.

## Constraints

- No new dependencies.

## Skills

- none

## Stop and ask

- Anything else.

## Next step

Start at A1.

## Decisions

- none

## Questions for me

- none

## Parked

- none

## Done

- [ ] Every criterion ticked
- [ ] Draft PR opened: #

### Evidence

none
`;
