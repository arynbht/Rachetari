// The validator (refit plan 5.4): precise errors for a card. `checkCard` is the function
// `rachetari check-card` will wrap; /plan, the runner and /done run the same one.
import { readFileSync } from "node:fs";

import {
  CARD_STATUSES,
  MAX_CRITERIA,
  MAX_FILES,
  RISK_TIERS,
  V1_OPTIONAL_HEADINGS,
  V2_HEADINGS,
  V2_KEYS,
  V2_OPTIONAL_KEYS,
} from "./format.js";
import { type Card, type Issue, listItems, parseCard } from "./parse.js";

export interface CheckResult {
  /** No errors. Warnings don't fail a card. */
  ok: boolean;
  format: 1 | 2;
  /** `Status: ready`: approved to run. */
  approved: boolean;
  errors: Issue[];
  warnings: Issue[];
  card: Card;
}

const placeholder = (s: string) => /^<.*>$/.test(s.trim());
/** `<...>` left from the template. Inside code (`/api/<name>`) it is part of the text. */
const hasPlaceholder = (s: string) =>
  /^`?<[^<>]*>`?$/.test(s.trim()) || /<[^<>]*>/.test(s.replace(/`[^`]*`/g, ""));
const oneOf = (list: readonly string[], v: string) => list.includes(v);

/** Collects errors and warnings for one card. */
class Report {
  readonly errors: Issue[];
  readonly warnings: Issue[] = [];
  constructor(readonly card: Card) {
    this.errors = [...card.problems];
  }
  err(code: string, message: string, extra: Partial<Issue> = {}) {
    this.errors.push({ code, message, ...extra });
  }
  warn(code: string, message: string, extra: Partial<Issue> = {}) {
    this.warnings.push({ code, message, ...extra });
  }
  sec(name: string) {
    return this.card.sections.find((s) => s.name === name);
  }
}

function checkFrontmatter(r: Report) {
  const fm = r.card.frontmatter;
  for (const key of V2_KEYS)
    if (!(key in fm))
      r.err("frontmatter-missing", `frontmatter is missing "${key}:"`);
  if (fm.format !== undefined && fm.format !== "2")
    r.err("format", `format must be 2, got "${fm.format}"`);
  for (const key of Object.keys(fm))
    if (!oneOf(V2_KEYS, key) && !oneOf(V2_OPTIONAL_KEYS, key))
      r.warn("frontmatter-unknown", `unknown frontmatter key "${key}:"`);
  if (fm.id && r.card.id && fm.id !== r.card.id)
    r.err(
      "id-mismatch",
      `frontmatter id ${fm.id} does not match title ${r.card.id}`,
    );
}

function checkHeader(r: Report) {
  const { card } = r;
  const v2 = card.format === 2;
  if (card.id === null)
    r.err("title", 'the title line must read "# T-NNNN · <title>"');
  if (v2) checkFrontmatter(r);
  if (card.status === null) {
    if (!v2 || "status" in card.frontmatter)
      r.err(
        "status-missing",
        `no status: set one of ${CARD_STATUSES.join(" | ")}`,
      );
  } else if (!oneOf(CARD_STATUSES, card.status))
    r.err(
      "status-value",
      `status "${card.status}" is not one of ${CARD_STATUSES.join(" | ")}`,
    );
  if (card.risk !== null) {
    const tier = v2 ? card.risk : card.risk.replace(" ", "-");
    if (!oneOf(RISK_TIERS, tier))
      r.err(
        "risk-value",
        `risk "${card.risk}" is not one of ${RISK_TIERS.join(" | ")}`,
      );
  } else if (v2 && "risk" in card.frontmatter)
    r.err("risk-value", `risk is empty; use one of ${RISK_TIERS.join(" | ")}`);
  else if (!v2)
    r.warn("risk-missing", 'v1 card has no "Gate:" (low | needs you)');
}

function checkHeadings(r: Report) {
  const v2 = r.card.format === 2;
  for (const h of V2_HEADINGS) {
    if (r.sec(h)) continue;
    const msg = `missing heading "## ${h}"`;
    if (!v2 && V1_OPTIONAL_HEADINGS.includes(h))
      r.warn("heading-missing", `${msg} (required in v2)`, { heading: h });
    else r.err("heading-missing", msg, { heading: h });
  }
  if (r.sec("Why") && !r.card.why)
    r.err("why-empty", '"Why" is empty', { heading: "Why" });
  const assumptions = r.sec("Assumptions");
  if (
    assumptions &&
    v2 &&
    listItems(assumptions).every((i) => placeholder(i.text))
  )
    r.err(
      "assumptions-empty",
      '"Assumptions" must list each assumption as a "- " bullet, or "- none"',
      { heading: "Assumptions", line: assumptions.line },
    );
}

function checkCriteria(r: Report) {
  const ac = r.sec("Acceptance criteria");
  if (!ac) return;
  const { criteria, badCriteria } = r.card;
  const at = { heading: ac.name };
  if (criteria.length === 0 && badCriteria.length === 0)
    r.err("criteria-empty", '"Acceptance criteria" lists no criterion', {
      ...at,
      line: ac.line,
    });
  for (const b of badCriteria)
    r.err(
      "criteria-shape",
      `not a criterion, write "- [ ] A<n>: <what must be true> · check: <how>": ${b.text.slice(0, 60)}`,
      { ...at, line: b.line },
    );
  const seen = new Set<string>();
  for (const c of criteria) {
    if (seen.has(c.id))
      r.err("criteria-duplicate", `criterion ${c.id} appears twice`, {
        line: c.line,
      });
    seen.add(c.id);
    if (!c.text || hasPlaceholder(c.text))
      r.err(
        "criteria-placeholder",
        `${c.id} is empty or still a template placeholder`,
        {
          line: c.line,
        },
      );
    if (!c.check)
      r.err(
        "criteria-no-check",
        `${c.id} has no check: add "· check: <command or what to look at>"`,
        { line: c.line },
      );
    else if (/^<[^>]*>$|…/.test(c.check))
      r.err(
        "criteria-placeholder",
        `${c.id}'s check is still a template placeholder`,
        {
          line: c.line,
        },
      );
  }
  if (criteria.length > MAX_CRITERIA)
    r.warn(
      "criteria-many",
      `${criteria.length} criteria; plans cap a card at ${MAX_CRITERIA}`,
    );
}

function checkFiles(r: Report) {
  const files = r.sec("Files in scope");
  if (!files) return;
  const at = { heading: files.name };
  const items = listItems(files);
  const real = items.filter(
    (i) => !placeholder(i.text) && !/^`?[^`\s]*…/.test(i.text),
  );
  const prose = files.body.filter(
    (l) =>
      l.trim() &&
      !/^\s*[-*+]\s/.test(l) &&
      !/^\s+\S/.test(l) &&
      !placeholder(l),
  );
  if (items.length === 0 && prose.length > 0)
    r.err(
      "files-not-list",
      '"Files in scope" must be a bulleted list, one backticked path per "- "',
      { ...at, line: files.line },
    );
  else if (real.length === 0)
    r.err("files-empty", '"Files in scope" lists no file', {
      ...at,
      line: files.line,
    });
  if (r.card.format === 2)
    for (const i of real)
      if (!/`[^`]+`/.test(i.text))
        r.err(
          "files-path",
          `put the path in backticks: ${i.text.slice(0, 60)}`,
          {
            ...at,
            line: i.line,
          },
        );
  if (real.length > MAX_FILES)
    r.warn(
      "files-many",
      `${real.length} files in scope; plans cap a card at ${MAX_FILES}`,
    );
}

function checkState(r: Report) {
  const { card } = r;
  const open = card.questions.filter((q) => q.open);
  if (card.status === "ready" && open.length > 0)
    r.warn(
      "questions-open",
      `status is ready but ${open.length} question(s) are still open`,
    );
  if (
    card.status === "done" &&
    card.criteria.some((c) => c.state === "unticked")
  )
    r.warn("done-unticked", "status is done but a criterion is not ticked");
}

export function validateCard(card: Card): CheckResult {
  const r = new Report(card);
  checkHeader(r);
  checkHeadings(r);
  checkCriteria(r);
  checkFiles(r);
  checkState(r);
  return {
    ok: r.errors.length === 0,
    format: card.format,
    approved: card.status === "ready",
    errors: r.errors,
    warnings: r.warnings,
    card,
  };
}

/**
 * Check a card given as its text, or as a path to a file. A string with a newline
 * is text; any other string is a path. A path that can't be read is one error.
 */
export function checkCard(input: string): CheckResult {
  let text = input;
  if (!input.includes("\n")) {
    try {
      text = readFileSync(input, "utf8");
    } catch (e) {
      const card = parseCard("");
      return {
        ok: false,
        format: 1,
        approved: false,
        errors: [
          {
            code: "unreadable",
            message: `cannot read ${input}: ${e instanceof Error ? e.message : String(e)}`,
          },
        ],
        warnings: [],
        card,
      };
    }
  }
  return validateCard(parseCard(text));
}
