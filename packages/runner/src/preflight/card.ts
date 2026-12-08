import { cardPackageValidator } from "./card-package.js";

/** The headings the v1 card template has. Kept for callers; the validator no longer uses it. */
export const REQUIRED_CARD_HEADINGS = [
  "Why",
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

/** The default validator: the card package's (refit 5.4). Injectable via `validator`. */
export const defaultCardValidator = cardPackageValidator;
