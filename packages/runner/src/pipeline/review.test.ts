import { describe, expect, it } from "vitest";

import { parseVerdict } from "./review.js";

const v = (o: unknown) => parseVerdict(JSON.stringify(o), "abc123");

describe("parseVerdict", () => {
  it("binds the verdict to the runner's sha", () => {
    expect(v({ approved: true, findings: [], sha: "other" })?.sha).toBe(
      "abc123",
    );
  });
  it("keeps a blocking finding that has file:line and evidence", () => {
    const r = v({
      approved: false,
      findings: [
        {
          severity: "blocking",
          where: "src/a.ts:12",
          evidence: "pnpm vitest run a.test.ts fails",
          text: "bug",
        },
      ],
    });
    expect(r?.approved).toBe(false);
    expect(r?.findings[0]?.severity).toBe("blocking");
  });
  it("downgrades a blocking finding without evidence or line", () => {
    const r = v({
      approved: false,
      findings: [
        { severity: "blocking", where: "src/a.ts", evidence: "x", text: "a" },
        { severity: "blocking", where: "src/a.ts:3", text: "b" },
      ],
    });
    expect(r?.approved).toBe(true);
    expect(r?.findings.map((f) => f.severity)).toEqual(["note", "note"]);
    expect(r?.findings[0]?.text).toContain("downgraded");
  });
  it("accepts fenced JSON", () => {
    expect(
      parseVerdict(
        'Verdict:\n```json\n{"approved":true,"findings":[]}\n```',
        "s",
      )?.approved,
    ).toBe(true);
  });
  it("returns undefined for unreadable or empty rejections", () => {
    expect(parseVerdict("looks fine", "s")).toBeUndefined();
    expect(v({ approved: false, findings: [] })).toBeUndefined();
    expect(v({ findings: [] })).toBeUndefined();
  });
});
