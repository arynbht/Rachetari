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
    dot: "bg-needs",
    text: "text-needs",
  },
  "n/a": {
    label: "N/A",
    dot: "bg-muted-foreground",
    text: "text-muted-foreground",
  },
};
