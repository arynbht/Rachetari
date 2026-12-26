import type { Finding, Result } from "./outcome.js";

export interface Report {
  url: string;
  at: string;
  requests: number;
  findings: Finding[];
}

const HEADINGS: ReadonlyArray<[Result, string]> = [
  ["broke in", "BROKE IN: fix these before launch"],
  ["unproven", "UNPROVEN: it answered, but what that means can't be told"],
  ["not tried", "NOT TRIED: nobody has looked at these"],
  ["held", "HELD"],
];

const count = (r: Report, result: Result): number =>
  r.findings.filter((f) => f.result === result).length;

const summary = (r: Report): string =>
  HEADINGS.map(([result]) => `${count(r, result)} ${result}`).join(", ");

const isKeyboard = (f: Finding): boolean => f.id.startsWith("keys.");

function consoleLines(f: Finding): string[] {
  const again =
    f.result === "broke in" || f.result === "unproven" ? f.repeat : [];
  return [
    `  ${f.title}  [${f.id}]`,
    `    ${f.what}`,
    ...(again[0] ? [`    again: ${again[0]}`] : []),
  ];
}

/** One missing account can stop ten checks: say the reason once. */
function notTriedLines(findings: readonly Finding[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const f of findings)
    byReason.set(f.what, [...(byReason.get(f.what) ?? []), f.title]);
  return [...byReason].flatMap(([why, titles]) => [
    ...titles.map((title) => `  ${title}`),
    `    ${why}`,
  ]);
}

/** What the owner reads in the terminal: the worst first, the full list in the report. */
export function consoleText(r: Report, reportPath: string): string {
  const sections = HEADINGS.flatMap(([result, heading]) => {
    const found = r.findings.filter((f) => f.result === result);
    return found.length === 0
      ? []
      : [
          "",
          `${heading} (${found.length})`,
          ...(result === "not tried"
            ? notTriedLines(found)
            : found.flatMap(consoleLines)),
        ];
  });
  return `${[
    `rachetari stranger: ${r.url}`,
    ...sections,
    "",
    `${summary(r)}. ${r.requests} requests, besides the browser's.`,
    `report: ${reportPath}`,
  ].join("\n")}\n`;
}

const oneCell = (s: string): string =>
  s.replaceAll("|", "\\|").replaceAll("\n", " ");

function table(findings: readonly Finding[]): string[] {
  return [
    "| Result | Check | What happened | Id |",
    "| --- | --- | --- | --- |",
    ...findings.map(
      (f) =>
        `| ${f.result === "broke in" ? "**broke in**" : f.result} | ${f.title} | ${oneCell(f.what)} | \`${f.id}\` |`,
    ),
  ];
}

export function markdown(r: Report): string {
  const again = r.findings.filter((f) => f.repeat.length > 0);
  return `${[
    "# What a stranger could do",
    "",
    `${r.url}, ${r.at}. ${summary(r)}. ${r.requests} requests.`,
    "",
    "**Held** means it was tried and stopped. **Unproven** means the app answered and what",
    "that means can't be told. **Not tried** means nobody has looked. This is a first look,",
    "not a full security test: the ids are explained in the kit's `setup/attacks.md`.",
    "",
    "## Getting in",
    "",
    ...table(r.findings.filter((f) => !isKeyboard(f))),
    "",
    "## Without a mouse",
    "",
    ...table(r.findings.filter(isKeyboard)),
    ...(again.length === 0 ? [] : ["", "## The requests, to try again"]),
    ...again.flatMap((f) => [
      "",
      `${f.title} (\`${f.id}\`, ${f.result}):`,
      "",
      "```sh",
      ...f.repeat,
      "```",
    ]),
  ].join("\n")}\n`;
}
