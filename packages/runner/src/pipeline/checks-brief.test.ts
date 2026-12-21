import { describe, expect, it } from "vitest";

import { describeChecks } from "./checks.js";

describe("describeChecks (trial F28)", () => {
  it("names the default commands for the platform", () => {
    expect(describeChecks("linux", undefined)).toBe(
      [
        "  lint: pnpm lint",
        "  typecheck: pnpm typecheck",
        "  tests: pnpm vitest run --changed develop",
      ].join("\n"),
    );
    expect(describeChecks("win32", undefined)).toContain("lint: pnpm.cmd lint");
  });

  it("uses the repo's commands and marks a check turned off", () => {
    const text = describeChecks("linux", {
      lint: ["npm", "run", "lint"],
      typecheck: [],
    });
    expect(text).toContain("lint: npm run lint");
    expect(text).toContain("typecheck: skipped (not configured)");
    expect(text).toContain("tests: pnpm vitest run --changed develop");
  });

  it("tests what changed since the card's base, not always develop", () => {
    expect(describeChecks("linux", undefined, "main")).toContain(
      "tests: pnpm vitest run --changed main",
    );
  });
});
