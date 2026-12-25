import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  diffSize,
  FAST_LANE,
  fastLaneGate,
  seedFastCard,
  SMALL_REVIEWER,
  sizedReviewer,
} from "./fast-lane.js";
import { fakeGit, ok } from "./fakes.js";

describe("the fast lane (SCOPE.md, refit 5.6)", () => {
  it("measures the diff without the card's own file", async () => {
    const { git } = fakeGit([
      [
        (a) => a[0] === "diff",
        ok("10\t2\tsrc/a.ts\n3\t1\tsrc/a.test.ts\n40\t0\tcards/F-1.md\n"),
      ],
    ]);
    expect(await diffSize(git, "/wt", "develop", "cards/F-1.md")).toEqual({
      lines: 16,
      files: 2,
    });
  });

  it("treats an unreadable diff as too big", async () => {
    const { git } = fakeGit([[(a) => a[0] === "diff", { code: 128 }]]);
    const size = await diffSize(git, "/wt", "develop", "cards/F-1.md");
    expect(
      fastLaneGate({ fast: { cardText: "" }, gate: "low" }, size).gate,
    ).toBe("needs-you");
  });

  it("keeps a small fast card low, and sends a bigger one to the owner with a note", () => {
    const fast = { fast: { cardText: "" }, gate: "low" as const };
    expect(
      fastLaneGate(fast, { lines: FAST_LANE.lines, files: FAST_LANE.files }),
    ).toEqual({
      gate: "low",
    });
    const big = fastLaneGate(fast, { lines: 51, files: 1 });
    expect(big.gate).toBe("needs-you");
    expect(big.note).toContain("51 lines in 1 files");
    expect(fastLaneGate(fast, { lines: 3, files: 3 }).gate).toBe("needs-you");
  });

  it("leaves ordinary cards alone, whatever their size", () => {
    expect(fastLaneGate({ gate: "low" }, { lines: 900, files: 9 })).toEqual({
      gate: "low",
    });
  });

  it("gives a small diff the lighter reviewer and a big one the default", () => {
    expect(sizedReviewer({ lines: 50, files: 3 })).toEqual(SMALL_REVIEWER);
    expect(sizedReviewer({ lines: 51, files: 1 })).toBeUndefined();
  });

  it("commits the card as the card branch's first commit", async () => {
    const { git, calls } = fakeGit([]);
    const written: Array<[string, string]> = [];
    const why = await seedFastCard(
      {
        git,
        fs: {
          readText: () => Promise.resolve(""),
          writeText: (p, t) => {
            written.push([p, t]);
            return Promise.resolve();
          },
        },
      },
      { fast: { cardText: "card" }, cardPath: "cards/F-1.md", cardId: "F-1" },
      "/wt",
    );
    expect(why).toBeUndefined();
    expect(written).toEqual([[join("/wt/cards/F-1.md"), "card"]]);
    expect(calls.map((c) => c.args.join(" "))).toEqual([
      "add -- cards/F-1.md",
      "commit -m card F-1: fast-lane card",
    ]);
  });

  it("says why when it cannot write the card, and does nothing for an ordinary card", async () => {
    const { git } = fakeGit([]);
    const fs = { readText: () => Promise.resolve("") };
    expect(
      await seedFastCard(
        { git, fs },
        { fast: { cardText: "c" }, cardPath: "cards/F-1.md", cardId: "F-1" },
        "/wt",
      ),
    ).toContain("writable");
    expect(
      await seedFastCard(
        { git, fs },
        { cardPath: "cards/T-1.md", cardId: "T-1" },
        "/wt",
      ),
    ).toBeUndefined();
  });
});
