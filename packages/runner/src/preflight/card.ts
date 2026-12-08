import type { CardValidation, CardValidator } from "./types.js";

/** The headings kit/setup/templates/CARD.md has. */
export const REQUIRED_CARD_HEADINGS = [
  "Why",
  "Acceptance criteria",
  "Files in scope",
  "Out of scope",
  "Constraints",
  "Skills",
  "Stop and ask",
  "Next step",
  "Decisions",
  "Questions for me",
  "Parked",
  "Done",
] as const;

function section(text: string, heading: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end < 0 ? rest : rest.slice(0, end)).join("\n");
}

function statusOf(text: string): string | undefined {
  const m = /^Status:\s*([a-z ]+?)\s*(?:<!--.*)?$/m.exec(text);
  return m?.[1];
}

/** Backticked paths in the "Files in scope" bullets. */
function filesInScope(body: string): string[] {
  const files: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (!/^\s*[-*]\s/.test(line)) continue;
    const m = /`([^`]+)`/.exec(line);
    if (m?.[1]) files.push(m[1].replace(/\\/g, "/"));
  }
  return files;
}

/**
 * The stand-in until 5.4's validator exists: the template's headings are all
 * there and Files in scope lists something. Approved means `Status: ready`.
 */
export const defaultCardValidator: CardValidator = {
  validate(cardText): CardValidation {
    const problems: string[] = [];
    for (const heading of REQUIRED_CARD_HEADINGS) {
      if (section(cardText, heading) === undefined)
        problems.push(`missing heading "## ${heading}"`);
    }
    const files = filesInScope(section(cardText, "Files in scope") ?? "");
    if (section(cardText, "Files in scope") !== undefined && files.length === 0)
      problems.push('"Files in scope" lists no file');
    const status = statusOf(cardText);
    if (status === undefined) problems.push("no Status line");
    return {
      valid: problems.length === 0,
      approved: status === "ready",
      filesInScope: files,
      problems,
    };
  },
};
