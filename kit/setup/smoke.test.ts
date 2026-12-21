import { describe, expect, it } from "vitest";

import { smoke } from "./smoke.mjs";

describe("setup smoke test (refit 3.9)", () => {
  it("sets up an empty and an existing scratch repo, overwrites nothing, in under 15 minutes", () => {
    const r = smoke();
    const failed = r.lines.filter((l) => l.includes("FAIL"));
    expect(failed).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.ms).toBeLessThan(15 * 60_000);
  }, 120_000);
});
