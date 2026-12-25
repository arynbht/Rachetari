import { describe, expect, it } from "vitest";
import { ALWAYS_DENIED_TOOLS } from "./permissions.js";

describe("installs are always denied", () => {
  it("denies the bare forms and remote-package runners too", () => {
    for (const rule of [
      "Bash(pnpm i)",
      "Bash(npm i)",
      "Bash(pnpm dlx*)",
      "Bash(pnpm i *)",
    ])
      expect(ALWAYS_DENIED_TOOLS).toContain(rule);
  });
});
