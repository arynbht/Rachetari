import type { ChecklistStatus } from "../../shared/ipc";

export interface StatusMeta {
  label: string;
  /** Tailwind background for the status dot. */
  dot: string;
  /** Tailwind text colour for the status label. */
  text: string;
}

export const STATUS_META: Record<ChecklistStatus, StatusMeta> = {
  pass: { label: "Pass", dot: "bg-ok", text: "text-ok" },
  fail: { label: "Fail", dot: "bg-bad", text: "text-bad" },
  unchecked: {
    label: "Unchecked",
    dot: "bg-need",
    text: "text-need",
  },
  // slate-400 (not 500) so the label clears WCAG AA contrast on the card bg.
  "n/a": {
    label: "N/A",
    dot: "bg-muted-foreground",
    text: "text-muted-foreground",
  },
};
