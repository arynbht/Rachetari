import { describe, expect, it } from "vitest";
import { parseVerdict } from "./review.js";

describe("parseVerdict, with output a reviewer really writes", () => {
  it("reads the JSON block after a quoted bash block", () => {
    const text = [
      "I ran the tests:",
      "```bash",
      "$ pnpm test",
      "FAIL src/a.test.ts",
      "```",
      "Verdict:",
      "```json",
      '{"approved": true, "findings": []}',
      "```",
    ].join("\n");
    expect(parseVerdict(text, "s1")).toMatchObject({
      approved: true,
      sha: "s1",
    });
  });

  it("keeps a blocking finding whose place is a line range", () => {
    const v = parseVerdict(
      JSON.stringify({
        approved: false,
        findings: [
          {
            severity: "blocking",
            where: "src/a.ts:12-20",
            evidence: "pnpm vitest run src/a.test.ts fails",
            text: "off by one",
          },
        ],
      }),
      "s1",
    );
    expect(v?.findings[0]?.severity).toBe("blocking");
    expect(v?.approved).toBe(false);
  });
});
