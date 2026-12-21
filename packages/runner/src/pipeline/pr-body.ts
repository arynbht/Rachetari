import type { CardRunInput, Finding, FixRoundKind } from "./types.js";

/** One review finding as a line: where, what, and the evidence. */
export const describeFinding = (f: Finding): string =>
  [f.where ? `${f.where}: ` : "", f.text, f.evidence ? ` (${f.evidence})` : ""]
    .join("")
    .trim();

export function prBody(
  input: Pick<CardRunInput, "cardPath" | "gate">,
  sha: string,
  rounds: FixRoundKind[],
  notes: string[],
): string {
  const lines = [
    `Card: ${input.cardPath}`,
    `Gate: ${input.gate}`,
    `Reviewed commit: ${sha} (a fresh reviewer approved it; the runner's checks passed after develop was merged in)`,
  ];
  if (rounds.length > 0) lines.push(`Fix rounds: ${rounds.join(", ")}`);
  if (notes.length > 0)
    lines.push(
      "",
      "Notes from review (not blocking):",
      ...notes.map((n) => `- ${n}`),
    );
  lines.push(
    "",
    "The criteria and their evidence are in the card file on this branch.",
  );
  return lines.join("\n");
}
