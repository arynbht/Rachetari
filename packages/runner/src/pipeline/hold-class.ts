import type { Gate, HeldReason, HoldClass, Outcome } from "./types.js";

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
  "over-budget": "check",
  "review-blocked": "review",
  "out-of-scope": "scope",
  "stop-and-ask": "question",
  "builder-question": "question",
  "card-refused": "question",
  "parent-held": "blocked",
};

export const held = (reason: HeldReason, detail: string): Outcome => ({
  kind: "held",
  reason,
  detail,
});

/** The class of a held or stopped outcome; undefined for merged and PR-opened cards. */
export function holdClass(o: Outcome): HoldClass | undefined {
  if (o.kind === "held") return CLASS_OF[o.reason] ?? "infra";
  if (o.kind === "stopped" && o.reason === "timeout") return "infra";
  return undefined;
}

/** A low card that was built, reviewed and integrated, and met trouble only at the merge. */
export function failedOnlyAtMerge(o: Outcome, gate: Gate): boolean {
  return (
    o.kind === "held" &&
    o.reason === "develop-not-checked-out" &&
    gate === "low"
  );
}
