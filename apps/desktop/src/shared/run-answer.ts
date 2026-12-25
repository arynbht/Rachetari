// The owner's answer to a builder's question, as the runner reads it from
// .rachetari/questions.md: free text, and a line of its own that names any more
// files the card may change. Pure and import-free, so main and the window share it.

export interface RunAnswer {
  text: string;
  /** Files the card may change too. */
  files: string[];
}

const ALLOW = /^[ \t]*Allow files:(.*)$/im;

const listOf = (s: string) =>
  s
    .split(",")
    .map((f) => f.replaceAll("`", "").trim())
    .filter(Boolean);

/** The files in a "a, b" field. */
export const filesFrom = (field: string): string[] => [
  ...new Set(listOf(field)),
];

/** What goes after "Answer:". */
export function writeRunAnswer({ text, files }: RunAnswer): string {
  const said = text.replace(/\r\n?/g, "\n").trim();
  return files.length > 0 ? `${said}\nAllow files: ${files.join(", ")}` : said;
}

/** The two parts of a written answer. */
export function readRunAnswer(answer: string): RunAnswer {
  const list = ALLOW.exec(answer)?.[1];
  return {
    text: (list === undefined ? answer : answer.replace(ALLOW, "")).trim(),
    files: filesFrom(list ?? ""),
  };
}

/** Files a question names in backticks: what the builder may be asking to change. */
export function filesNamed(question: string): string[] {
  const named = [...question.matchAll(/`([^`\s]+)`/g)].map((m) => m[1] ?? "");
  return [
    ...new Set(
      named.filter((f) => /^[\w@.][\w@.()[\]/-]*\.[A-Za-z]\w{0,5}$/.test(f)),
    ),
  ];
}

/** Why a file can't be allowed, or null. */
export function fileProblem(file: string): string | null {
  if (/[\r\n,`]/.test(file)) return `"${file}" isn't one file's path`;
  if (/^([/\\~]|[A-Za-z]:)/.test(file) || file.split(/[/\\]/).includes(".."))
    return `"${file}" is outside the repo`;
  return null;
}
