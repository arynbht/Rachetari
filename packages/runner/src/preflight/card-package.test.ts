import { describe, expect, it } from "vitest";

import { cardPackageValidator } from "./card-package.js";

const v2 = (status: string, extra = "") =>
  [
    "---",
    "format: 2",
    "id: T-1",
    `status: ${status}`,
    "risk: low",
    "branch: card/T-1",
    "held-by:",
    "created: 2026-12-08",
    "source: test",
    "---",
    "# T-1: thing",
    extra,
  ].join("\n");

describe("cardPackageValidator", () => {
  it("treats the input as text, never as a path", () => {
    const r = cardPackageValidator.validate("package.json");
    expect(r.valid).toBe(false);
    expect(r.approved).toBe(false);
  });
  it("is not valid for an empty card and says why", () => {
    const r = cardPackageValidator.validate(v2("ready"));
    expect(r.valid).toBe(false);
    expect(r.problems.length).toBeGreaterThan(0);
  });
  it("approved follows Status: ready", () => {
    expect(cardPackageValidator.validate(v2("ready")).approved).toBe(true);
    expect(cardPackageValidator.validate(v2("draft")).approved).toBe(false);
  });
});
