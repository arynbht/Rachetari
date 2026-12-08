import { parseCard, validateCard } from "@arynbht/rachetari-card";

import type { CardValidation, CardValidator } from "./types.js";

/**
 * The validator backed by `@arynbht/rachetari-card` (refit 5.4): valid means no errors,
 * approved means `Status: ready`. The text is always parsed as text, never read as a path.
 * `rachetari run` passes this as the loop's validator. It is NOT yet the default in
 * `card.ts`: the 4.1 tests run that default on a barely filled template, which this
 * validator correctly rejects (see the PR's questions).
 */
export const cardPackageValidator: CardValidator = {
  validate(cardText): CardValidation {
    const r = validateCard(parseCard(cardText));
    return {
      valid: r.ok,
      approved: r.approved,
      filesInScope: r.card.filesInScope.map((f) => f.replaceAll("\\", "/")),
      problems: r.errors.map((e) => e.message),
    };
  },
};
