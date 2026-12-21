import { forOwnerLines } from "./diff.js";
import type {
  CardRunInput,
  DiffFinding,
  Finding,
  FixRoundKind,
} from "./types.js";

/** One review finding as a line: where, what, and the evidence. */
export const describeFinding = (f: Finding): string =>
  [f.where ? `${f.where}: ` : "", f.text, f.evidence ? ` (${f.evidence})` : ""]
    .join("")
    .trim();

export function prBody(
  input: Pick<CardRunInput, "cardPath" | "gate"> & { base: string },
  sha: string,
  rounds: FixRoundKind[],
  notes: string[],
  forOwner: DiffFinding[] = [],
): string {
  const lines = [
    `Card: ${input.cardPath}`,
    `Gate: ${input.gate}`,
    `Reviewed commit: ${sha} (a fresh reviewer approved it; the runner's checks passed after ${input.base} was merged in)`,
  ];
  if (rounds.length > 0) lines.push(`Fix rounds: ${rounds.join(", ")}`);
  lines.push(...forOwnerLines(forOwner));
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
