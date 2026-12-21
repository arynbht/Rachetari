import { describe, expect, it } from "vitest";

import { markReady } from "../engine/card-commit";
import { parseCard } from "./parse";

const v2 = [
  "---",
  "format: 2",
  "id: T-0101",
  "status: draft",
  "risk: low",
  "branch: card/T-0101",
  "held_by: nobody",
  "created: 2026-12-21",
  "source: plan",
  "---",
  "# T-0101 · A planned card",
  "",
  "## Why",
  "",
  "Because.",
  "",
  "## Acceptance criteria",
  "",
  "- [ ] A1: it works · check: pnpm test",
  "",
  "## Files in scope",
  "",
  "- `src/a.ts`",
  "",
].join("\n");

describe("a card /plan writes (v2, frontmatter)", () => {
  it("parses, with its fields from the frontmatter", () => {
    const c = parseCard(v2);
    expect(c).toMatchObject({
      id: "T-0101",
      title: "A planned card",
      status: "draft",
      heldBy: null,
      created: "2026-12-21",
      source: "plan",
      gate: "low",
      why: "Because.",
      filesInScope: ["`src/a.ts`"],
    });
    expect(c?.criteria.map((x) => x.id)).toEqual(["A1"]);
  });

  it("can be marked ready, which edits only the frontmatter status", () => {
    const out = markReady.edit(v2);
    expect(typeof out).toBe("string");
    expect(out).toContain("status: ready");
    expect((out as string).replace("status: ready", "status: draft")).toBe(v2);
  });
});
