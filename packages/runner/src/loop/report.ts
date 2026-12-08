import type { Outcome } from "../pipeline/types.js";
import type { CardState, RunState } from "./types.js";

const describe = (o: Outcome | undefined): string => {
  if (!o) return "not run";
  switch (o.kind) {
    case "merged":
      return `merged (${o.sha.slice(0, 8)})`;
    case "pr-opened":
      return `PR opened: ${o.url}`;
    case "held":
      return `HELD (${o.reason}): ${o.detail}`;
    case "stopped":
      return `STOPPED (${o.reason}): ${o.detail}`;
  }
};

function section(c: CardState): string {
  const lines = [`## ${c.card.cardId}`, `- Outcome: ${describe(c.outcome)}`];
  if (c.fixRounds !== undefined) lines.push(`- Fix rounds: ${c.fixRounds}`);
  if (c.costUsd !== undefined) lines.push(`- Cost: $${c.costUsd.toFixed(2)}`);
  if (c.lines !== undefined) lines.push(`- Lines changed: ${c.lines}`);
  if (c.cleanup)
    lines.push(`- Cleanup: ${c.cleanup.status} - ${c.cleanup.detail}`);
  return lines.join("\n");
}

/** The whole run report, rebuilt from the state so a restart never loses a section. */
export function renderReport(state: RunState): string {
  const head = [
    `# Run ${state.runId}`,
    `Status: ${state.status}${state.stopReason ? ` (${state.stopReason})` : ""}${state.stopDetail ? `: ${state.stopDetail}` : ""}`,
    `Cards run: ${state.usage.cards}; lines changed: ${state.usage.reviewableLines}`,
  ].join("\n");
  const body = state.cards
    .filter((c) => c.outcome !== undefined || c.status !== "pending")
    .map(section);
  return `${[head, ...body].join("\n\n")}\n`;
}
