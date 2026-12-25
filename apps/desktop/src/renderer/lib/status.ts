import { Check, CircleHelp, type LucideIcon, Minus, X } from "lucide-react";

import type { ChecklistStatus } from "../../shared/ipc";

export interface StatusMeta {
  label: string;
  Icon: LucideIcon;
  /** Text colour for the icon and the label, on a row's tint. */
  text: string;
  /** Its mark among the ticks at the top of Health. */
  fill: string;
}

export const STATUS_META: Record<ChecklistStatus, StatusMeta> = {
  pass: { label: "Pass", Icon: Check, text: "text-ok", fill: "bg-foreground" },
  fail: { label: "Fail", Icon: X, text: "text-bad", fill: "bg-bad" },
  unchecked: {
    label: "Unchecked",
    Icon: CircleHelp,
    text: "text-need",
    fill: "bg-quiet ring-1 ring-inset ring-foreground",
  },
  "n/a": {
    label: "N/A",
    Icon: Minus,
    text: "text-muted-foreground",
    fill: "bg-foreground/25",
  },
};
