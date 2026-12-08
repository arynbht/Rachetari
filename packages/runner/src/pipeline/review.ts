import type { Finding, FindingSeverity, Verdict } from "./types.js";

const WHERE = /^[^\s:]+:\d+$/;

function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate =
    fenced?.[1] ?? text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}

/**
 * A blocking finding needs `file:line` and a failing test or command; without both it
 * is downgraded to a note (plan 4.2 step 5). Returns the finding and whether it was downgraded.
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
  const proven =
    where !== undefined && WHERE.test(where) && evidence !== undefined;
  const severity: FindingSeverity =
    wanted === "blocking" && proven ? "blocking" : "note";
  return {
    severity,
    where,
    evidence,
    text: str(r.text) ?? "(no text)",
    downgraded: wanted === "blocking" && severity === "note",
  };
}

/**
 * Reads the reviewer's answer: JSON `{ "approved": boolean, "findings": [...] }`.
 * The verdict is stamped with `sha`, the commit the runner gave the reviewer, not any
 * sha the reviewer wrote. Unreadable output is `undefined` (the card is held).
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
  const blocking = findings.some((f) => f.severity === "blocking");
  // A rejection with no finding at all says nothing the runner can act on.
  if (!json.approved && findings.length === 0) return undefined;
  // Only a proven blocking finding blocks; a rejection whose findings were all
  // downgraded to notes passes, as the plan says.
  return { sha, approved: !blocking, findings };
}
