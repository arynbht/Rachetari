// The card format v2 (refit plan 5.4): a frontmatter block, then fixed `## ` headings.
//
//   ---
//   format: 2
//   id: T-0000
//   status: draft            # draft | ready | in progress | blocked | done
//   risk: low                # low | needs-you
//   branch: card/T-0000
//   held_by: nobody          # a machine name, or nobody
//   created: 2026-12-08
//   source: prompt
//   depends_on: [T-0012]     # optional: cards that must be merged first
//   ---
//   # T-0000 · <title, as a conventional commit subject>
//   ## Why  ## Assumptions  ## Acceptance criteria  ## Files in scope  ...
//
// v1 (today's kit template) has no frontmatter: `Status:`, `Branch: · Held by:` and
// `Created: · Source: · Gate:` lines under the title. The parser reads both.

export const CARD_STATUSES = [
  "draft",
  "ready",
  "in progress",
  "blocked",
  "done",
] as const;
export type CardStatus = (typeof CARD_STATUSES)[number];

export const RISK_TIERS = ["low", "needs-you"] as const;
export type RiskTier = (typeof RISK_TIERS)[number];

/** The headings v2 requires, in order. */
export const V2_HEADINGS = [
  "Why",
  "Assumptions",
  "Acceptance criteria",
  "Files in scope",
  "Out of scope",
  "Constraints",
  "Skills",
  "Stop and ask",
  "Next step",
  "Decisions",
  "Questions for me",
  "Parked",
  "Done",
] as const;

/** v1 had no Assumptions, and cards/TEMPLATE.md had no Parked: warnings in v1. */
export const V1_OPTIONAL_HEADINGS: readonly string[] = [
  "Assumptions",
  "Parked",
];

/** Frontmatter keys v2 requires. */
export const V2_KEYS = [
  "format",
  "id",
  "status",
  "risk",
  "branch",
  "held_by",
  "created",
  "source",
] as const;

/** Frontmatter keys v2 accepts but does not require. */
export const V2_OPTIONAL_KEYS = ["depends_on"] as const;

/** The size limits `/plan` uses (`LIMITS` in its plan.mjs): warnings, not errors. */
export const MAX_CRITERIA = 5;
export const MAX_FILES = 10;
