import type { ChecksReport, Outcome } from "./types.js";

/** The builder's "STOPPED: <question>" line, when it stopped to ask. */
export function stoppedLine(text: string): string | undefined {
  return /^\s*STOPPED:\s*(.+)$/m.exec(text)?.[1]?.trim();
}

/** A stop-and-ask or out-of-scope diff holds the card at once, with no fix round. */
export function diffHold(report: ChecksReport): Outcome | undefined {
  if (report.stopAndAsk.length > 0)
    return {
      kind: "held",
      reason: "stop-and-ask",
      detail: report.stopAndAsk
        .map((f) => `${f.kind}: ${f.path} (${f.detail})`)
        .join("\n"),
    };
  if (report.outOfScope.length > 0)
    return {
      kind: "held",
      reason: "out-of-scope",
      detail: `outside Files in scope: ${report.outOfScope.map((f) => f.path).join(", ")}`,
    };
  return undefined;
}
