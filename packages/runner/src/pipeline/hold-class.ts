import type { HeldReason, HoldClass, Outcome } from "./types.js";

export const HOLD_CLASSES: readonly HoldClass[] = [
  "infra",
  "check",
  "review",
  "scope",
  "question",
  "blocked",
];

const CLASS_OF: Record<HeldReason, HoldClass> = {
  preflight: "infra",
  "worktree-failed": "infra",
  "builder-failed": "infra",
  "review-unusable": "infra",
  "head-moved-during-review": "infra",
  "merge-conflict": "infra",
  "develop-not-checked-out": "infra",
  "push-failed": "infra",
  "pr-failed": "infra",
  "checks-failed-twice": "check",
  "integration-checks-failed": "check",
  "review-blocked": "review",
  "out-of-scope": "scope",
  "stop-and-ask": "question",
  "builder-question": "question",
  "card-refused": "question",
  "parent-held": "blocked",
};

/** The class of a held or stopped outcome; undefined for merged and PR-opened cards. */
export function holdClass(o: Outcome): HoldClass | undefined {
  if (o.kind === "held") return CLASS_OF[o.reason] ?? "infra";
  if (o.kind === "stopped" && o.reason === "timeout") return "infra";
  return undefined;
}
