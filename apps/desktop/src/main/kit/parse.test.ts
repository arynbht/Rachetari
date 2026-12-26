import { describe, expect, it } from "vitest";

import { parseCard } from "./parse";

const card = (body: string) =>
  parseCard(`# T-0001 · x\n\nStatus: ready\n\n${body}\n`);

describe("parseCard", () => {
  it("keeps the check and the UNTESTED mark of a criterion wrapped over lines", () => {
    const c = card(
      `## Acceptance criteria

- [x] A1: the list
  loads fast · check: \`pnpm test\`
  UNTESTED
- [ ] A2: short · check: look`,
    );
    expect(c?.criteria).toEqual([
      {
        id: "A1",
        text: "the list loads fast",
        check: "pnpm test",
        state: "untested",
      },
      { id: "A2", text: "short", check: "look", state: "unticked" },
    ]);
  });

  it("does not count 'None.' as an open question", () => {
    expect(card("## Questions for me\n\n- [ ] None.")?.questions).toEqual([]);
  });
});
