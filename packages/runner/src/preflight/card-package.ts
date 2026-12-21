import { parseCard, validateCard } from "@arynbht/rachetari-card";

import type { CardValidation, CardValidator } from "./types.js";

/**
 * The validator backed by `@arynbht/rachetari-card` (refit 5.4): valid means no errors,
 * approved means `Status: ready`. The text is always parsed as text, never read as a path.
 * It is the default validator (`defaultCardValidator` in card.ts); callers may inject another.
 */
export const cardPackageValidator: CardValidator = {
  validate(cardText): CardValidation {
    const r = validateCard(parseCard(cardText));
    return {
      valid: r.ok,
      approved: r.approved,
      filesInScope: r.card.filesInScope.map((f) => f.replaceAll("\\", "/")),
      problems: r.errors.map((e) => e.message),
      skills: r.card.skills,
    };
  },
};
