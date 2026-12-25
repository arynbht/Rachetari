import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");

// The structure rules only work when the agents that write and review code are told to
// read them: before 2026-12-25 the slop list existed and the builder never saw it.
describe("the structure rules reach the agents", () => {
  it("/setup ends a CONSTRAINTS.md with both sections, from templates that exist", () => {
    const setup = read("./setup/SKILL.md");
    for (const [name, heading] of [
      ["structure", "## Structure"],
      ["slop", "## Slop"],
    ]) {
      expect(setup).toContain(`templates/CONSTRAINTS-${name}.md`);
      expect(read(`./setup/templates/CONSTRAINTS-${name}.md`)).toMatch(new RegExp(`^${heading}$`, "m"));
    }
  });

  it("an interactive session is told to read CONSTRAINTS.md", () => {
    expect(read("./setup/templates/CLAUDE-section.md")).toContain("read `CONSTRAINTS.md`");
  });

  it("the builder reads CONSTRAINTS.md, and the reviewer reports structure as notes only", () => {
    expect(read("./setup/templates/agents/builder.md")).toContain("Read `CONSTRAINTS.md`");
    expect(read("./setup/templates/agents/reviewer.md")).toMatch(/"Structure" section[\s\S]*always\s+as notes/);
  });
});
