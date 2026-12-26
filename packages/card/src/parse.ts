// The one card parser (refit plan 5.4). Pure functions over text. Reads v2 (frontmatter)
// and v1 (the kit template's header lines). Never throws and never returns null: a
// broken card parses as far as it can, and validate.ts says what is wrong.

export type CriterionState = "ticked" | "unticked" | "untested";

export interface Criterion {
  id: string;
  text: string;
  check: string | null;
  state: CriterionState;
  /** 1-based line of the criterion's first line. */
  line: number;
}

export interface Question {
  /** The question as written, wrapped lines joined with one space, without its answer. */
  text: string;
  open: boolean;
  /** The `Answer:` line written under it, or null. */
  answer: string | null;
  line: number;
}

export interface Issue {
  code: string;
  message: string;
  line?: number;
  heading?: string;
}

export interface Section {
  name: string;
  /** 1-based line of the `## ` heading. */
  line: number;
  body: string[];
}

export interface Card {
  format: 1 | 2;
  id: string | null;
  title: string | null;
  status: string | null;
  /** v2 `risk:`, or v1's `Gate:` (as written). */
  risk: string | null;
  branch: string | null;
  /** The machine holding it, or null for nobody or a template placeholder. */
  heldBy: string | null;
  created: string | null;
  source: string | null;
  /** Card ids that must be merged first: frontmatter `depends_on`, else "Depends on:" under the title. */
  dependsOn: string[];
  frontmatter: Record<string, string>;
  why: string;
  assumptions: string[];
  criteria: Criterion[];
  /** Items of "Acceptance criteria" that are not `- [ ] A1: ...` lines. */
  badCriteria: { text: string; line: number }[];
  /** One entry per bullet: its backticked path when it has one, else its text. */
  filesInScope: string[];
  outOfScope: string[];
  constraints: string[];
  skills: string[];
  nextStep: string;
  decisions: string[];
  questions: Question[];
  parked: string[];
  evidence: string;
  /** The PR number once "Draft PR opened: #N" is filled in. */
  pr: number | null;
  sections: Section[];
  /** Problems found while parsing (frontmatter, duplicate headings). */
  problems: Issue[];
}

export interface Item {
  text: string;
  line: number;
  /** The checkbox: " ", "x", or null for a plain bullet. */
  box: string | null;
}

const isPlaceholder = (s: string) => /^<.*>$/.test(s.trim());
/** A line that ends an item: blank, a list item, a heading. */
const ITEM_END = /^\s*(?:$|[-*+](?:\s|$)|\d+[.)](?:\s|$)|#{1,6}(?:\s|$))/;
const ITEM_START = /^[-*+] (?:\[([ xX])\] )?(.*)$/;

/**
 * The top-level list items of a section. An item is its `- ` line plus the lines
 * that continue it (wrapped or indented under it), trimmed and joined with one
 * space. A blank line, a list item or a heading ends it.
 */
export function listItems(section: Section | undefined): Item[] {
  const items: Item[] = [];
  let current: Item | null = null;
  (section?.body ?? []).forEach((line, i) => {
    const m = ITEM_START.exec(line);
    if (m) {
      current = {
        text: (m[2] ?? "").trim(),
        line: (section?.line ?? 0) + 1 + i,
        box: m[1] ?? null,
      };
      items.push(current);
    } else if (current && !ITEM_END.test(line)) {
      current.text = `${current.text} ${line.trim()}`.trim();
    } else current = null;
  });
  return items;
}

/** Split into `## ` sections, ignoring headings inside fenced code blocks. */
function splitSections(lines: string[], from: number, problems: Issue[]) {
  const sections: Section[] = [];
  let current: Section | null = null;
  let fence: string | null = null;
  for (let i = from; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const f = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (f) {
      if (fence === null) fence = f;
      else if (f.startsWith(fence[0] ?? "")) fence = null;
    }
    const h = fence === null ? /^## (.+?)\s*$/.exec(line) : null;
    if (h?.[1]) {
      current = { name: h[1], line: i + 1, body: [] };
      if (sections.some((s) => s.name === current?.name))
        problems.push({
          code: "duplicate-heading",
          message: `heading "## ${h[1]}" appears twice`,
          line: i + 1,
          heading: h[1],
        });
      sections.push(current);
    } else current?.body.push(line);
  }
  return sections;
}

function parseFrontmatter(lines: string[], problems: Issue[]) {
  const fm: Record<string, string> = {};
  if (lines[0]?.trim() !== "---") return { fm: null, end: 0 };
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (close < 0) {
    problems.push({
      code: "frontmatter-unclosed",
      message: 'frontmatter starts with "---" on line 1 but is never closed',
      line: 1,
    });
    return { fm, end: lines.length };
  }
  for (let i = 1; i < close; i++) {
    const line = lines[i] ?? "";
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const m = /^([A-Za-z_][\w-]*):\s*(.*?)\s*$/.exec(line);
    if (!m?.[1]) {
      problems.push({
        code: "frontmatter-line",
        message: `frontmatter line is not "key: value": ${line.trim()}`,
        line: i + 1,
      });
      continue;
    }
    if (m[1] in fm)
      problems.push({
        code: "frontmatter-duplicate",
        message: `frontmatter key "${m[1]}" is set twice`,
        line: i + 1,
      });
    // Unquote, and drop a trailing ` # comment` on an unquoted value.
    let v = m[2] ?? "";
    const q = /^(["'])(.*)\1$/.exec(v);
    v = q ? (q[2] ?? "") : v.replace(/\s+#.*$/, "");
    fm[m[1]] = v.trim();
  }
  return { fm, end: close + 1 };
}

/** `Key: value` out of a v1 header line, where fields are separated by ` · `. */
function v1Field(text: string, name: string): string | null {
  const m = new RegExp(
    `(?:^|·)\\s*${name}:\\s*([^·\\n]*?)\\s*(?:<!--.*)?(?:·|$)`,
    "m",
  ).exec(text);
  return m?.[1]?.trim() || null;
}

const text = (s: Section | undefined) =>
  (s?.body ?? [])
    .map((l) => l.trim())
    .filter((l) => l && !isPlaceholder(l))
    .join(" ");

const bullets = (s: Section | undefined) =>
  listItems(s)
    .map((i) => i.text)
    .filter((t) => t && !isPlaceholder(t));

/** One criterion item, or null when it isn't `- [ ] A1: text · check: cmd`. */
function criterionOf(item: Item): Criterion | null {
  const m = /^(A\d+):\s*(.*)$/.exec(item.text);
  if (item.box === null || !m?.[1]) return null;
  const rest = m[2] ?? "";
  const [claim = "", ...tail] = rest.split(/\s+·\s+check(?:\s*\([^)]*\))?:\s*/);
  const rawCheck = tail.join(" · check: ").trim();
  const check = rawCheck
    .replace(/\s*\bUNTESTED\b\s*$/, "")
    .trim()
    .replace(/^`([^`]+)`$/, "$1");
  const state: CriterionState = /\bUNTESTED\b/.test(rest)
    ? "untested"
    : item.box === " "
      ? "unticked"
      : "ticked";
  return {
    id: m[1],
    text: claim.trim(),
    check: check || null,
    state,
    line: item.line,
  };
}

/** A box that says there is nothing to ask. */
const NONE = /^\(?none\.?\)?\.?$/i;

function questionsOf(section: Section | undefined): Question[] {
  const out: Question[] = [];
  for (const it of listItems(section)) {
    if (it.box === null || NONE.test(it.text) || isPlaceholder(it.text))
      continue;
    // A question's template shape with a placeholder ask is not a question.
    if (/^<[^>]*>\s+(?:[—–]\s+)?Recommended:/.test(it.text)) continue;
    const at = it.text.search(/\bAnswer:\s*/);
    const ask = at < 0 ? it.text : it.text.slice(0, at).trim();
    const answer =
      at < 0
        ? null
        : it.text
            .slice(at)
            .replace(/^Answer:\s*/, "")
            .trim();
    out.push({ text: ask, open: it.box === " ", answer, line: it.line });
  }
  return out;
}

/** The first fenced block of "Done", without the template's placeholder. */
function evidenceOf(done: Section | undefined): string {
  const e = /```[^\n]*\n([\s\S]*?)\n```/.exec(
    (done?.body ?? []).join("\n"),
  )?.[1];
  return e && e.trim() !== "<commands and results>" ? e : "";
}

const CARD_ID = /\bT-\d{4,}\b/g;

/** `depends_on: [T-0012, T-0013]` in frontmatter, or "Depends on: T-0012, T-0013." in the header. */
function dependsOnOf(
  fm: Record<string, string> | null,
  head: string,
): string[] {
  const raw = fm?.["depends_on"] ?? /Depends on:\s*([^.\n]*)/i.exec(head)?.[1];
  return [...new Set(raw?.match(CARD_ID) ?? [])];
}

type Header = Pick<
  Card,
  "status" | "risk" | "branch" | "heldBy" | "created" | "source"
>;

/** The header fields: from frontmatter in v2, from the `Key: value ·` lines in v1. */
function headerOf(fm: Record<string, string> | null, v1Head: string): Header {
  const pick = (key: string, v1Name: string) =>
    (fm ? fm[key] : v1Field(v1Head, v1Name)) || null;
  const held = pick("held_by", "Held by");
  return {
    status: pick("status", "Status"),
    risk: pick("risk", "Gate"),
    branch: pick("branch", "Branch"),
    heldBy: !held || held === "nobody" || isPlaceholder(held) ? null : held,
    created: pick("created", "Created"),
    source: pick("source", "Source"),
  };
}

export function parseCard(input: string): Card {
  const lines = (input.charCodeAt(0) === 0xfeff ? input.slice(1) : input).split(
    /\r?\n/,
  );
  const problems: Issue[] = [];
  const { fm, end } = parseFrontmatter(lines, problems);
  const sections = splitSections(lines, end, problems);
  const get = (name: string) => sections.find((s) => s.name === name);

  // The title line: the first `# ` line after the frontmatter.
  const h1 = lines.findIndex((l, i) => i >= end && /^# /.test(l));
  const head = /^# (T-\d{4,}) · (.+?)\s*$/.exec(lines[h1] ?? "");
  const firstHeading = sections[0]?.line ?? lines.length + 1;
  const v1Head = lines.slice(h1 < 0 ? 0 : h1 + 1, firstHeading - 1).join("\n");

  const criteria: Criterion[] = [];
  const badCriteria: { text: string; line: number }[] = [];
  for (const it of listItems(get("Acceptance criteria"))) {
    const c = criterionOf(it);
    if (c) criteria.push(c);
    else badCriteria.push({ text: it.text, line: it.line });
  }
  const pr = /Draft PR opened: #(\d+)/.exec(
    (get("Done")?.body ?? []).join("\n"),
  )?.[1];

  return {
    format: fm ? 2 : 1,
    id: head?.[1] ?? null,
    title: head?.[2] ?? null,
    ...headerOf(fm, v1Head),
    dependsOn: dependsOnOf(fm, v1Head),
    frontmatter: fm ?? {},
    why: text(get("Why")),
    assumptions: bullets(get("Assumptions")),
    criteria,
    badCriteria,
    filesInScope: bullets(get("Files in scope")).map(
      (t) => /`([^`]+)`/.exec(t)?.[1] ?? t,
    ),
    outOfScope: bullets(get("Out of scope")),
    constraints: bullets(get("Constraints")),
    skills: bullets(get("Skills")),
    nextStep: text(get("Next step")),
    decisions: bullets(get("Decisions")),
    questions: questionsOf(get("Questions for me")),
    parked: bullets(get("Parked")),
    evidence: evidenceOf(get("Done")),
    pr: pr ? Number(pr) : null,
    sections,
    problems,
  };
}
