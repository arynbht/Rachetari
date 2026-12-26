import { describe, expect, it } from "vitest";

import { renderReport } from "./report.js";
import type { CardState } from "./types.js";

const report = (extra: Partial<CardState>) =>
  renderReport({
    v: 1,
    runId: "r",
    startedAt: 0,
    status: "complete",
    usage: { cards: 1, reviewableLines: 4 },
    cards: [
      {
        card: {
          cardId: "a",
          cardPath: "CARD.md",
          cardText: "",
          filesInScope: [],
          gate: "low",
        },
        status: "done",
        outcome: { kind: "merged", sha: "sha1" },
        ...extra,
      },
    ],
  });

describe("the run report", () => {
  it("says which skills each card was given, or that it named none", () => {
    expect(report({ skills: ["ui/taste", "security/hardening"] })).toContain(
      "- Skills: ui/taste, security/hardening\n",
    );
    expect(report({ skills: [] })).toContain("- Skills: none named");
    // A run from before skills were recorded says nothing it doesn't know.
    expect(report({})).not.toContain("Skills");
  });
});
