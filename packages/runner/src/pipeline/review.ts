import { isFloorRule } from "./floor.js";
import type { Finding, FindingSeverity, Verdict } from "./types.js";

const WHERE = /^[^\s:]+:\d+(?:-\d+)?$/;

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/**
 * The verdict is the last fenced block that parses as JSON (a reviewer may quote
 * command output in other blocks first), else the text between the first `{` and the
 * last `}`.
 */
function extractJson(text: string): unknown {
  const blocks = [...text.matchAll(/```[a-z]*\s*([\s\S]*?)```/g)];
  for (const b of blocks.reverse()) {
    const json = parse(b[1] ?? "");
    if (json && typeof json === "object") return json;
  }
  return parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}

/**
 * A blocking finding needs `file:line` (or `file:12-20`) and a failing test or command; without both it
 * is downgraded to a note. A finding on the safety floor (`rule`, see floor.ts) blocks with
 * `file:line` alone, even one the reviewer called a note. Returns the finding and whether
 * it was downgraded.
 */
export function normalizeFinding(
  raw: unknown,
): Finding & { downgraded: boolean } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown) =>
    typeof v === "string" && v.trim() ? v.trim() : undefined;
  const wanted: FindingSeverity =
    r.severity === "blocking" ? "blocking" : "note";
  const where = str(r.where);
  const evidence = str(r.evidence);
  const rule = isFloorRule(r.rule) ? r.rule : undefined;
  const placed = where !== undefined && WHERE.test(where);
  const proven = wanted === "blocking" && placed && evidence !== undefined;
  const severity: FindingSeverity =
    proven || (rule !== undefined && placed) ? "blocking" : "note";
  return {
    severity,
    where,
    evidence,
    ...(rule ? { rule } : {}),
    text: str(r.text) ?? "(no text)",
    downgraded: wanted === "blocking" && severity === "note",
  };
}

/**
 * Reads the reviewer's answer: JSON `{ "approved": boolean, "findings": [...] }`.
 * The verdict is stamped with `sha`, the commit the runner gave the reviewer, not any
 * sha the reviewer wrote. Unreadable output is `undefined` (the card is held).
 * `approved` is recomputed: true exactly when no proven blocking finding is left, so a
 * reviewer that rejects with notes only is approved, and one that approves while
 * listing a proven blocking finding is not. A rejection with no findings at all is
 * unreadable.
 */
export function parseVerdict(text: string, sha: string): Verdict | undefined {
  const json = extractJson(text) as Record<string, unknown> | undefined;
  if (!json || typeof json !== "object" || !Array.isArray(json.findings))
    return undefined;
  if (typeof json.approved !== "boolean") return undefined;
  const findings = json.findings.map((f) => {
    const { downgraded, ...rest } = normalizeFinding(f);
    return downgraded
      ? {
          ...rest,
          text: `(downgraded, no file:line plus evidence) ${rest.text}`,
        }
      : rest;
  });
  if (!json.approved && findings.length === 0) return undefined;
  const hasProvenBlockingFinding = findings.some(
    (f) => f.severity === "blocking",
  );
  return { sha, approved: !hasProvenBlockingFinding, findings };
}
