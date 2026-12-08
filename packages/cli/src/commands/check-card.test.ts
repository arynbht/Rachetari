import { describe, expect, it } from "vitest";

import { type CheckCardIo, runCheckCard } from "./check-card.js";
import { card } from "./fixtures.js";

function io(stdin = "") {
  const out: string[] = [];
  const err: string[] = [];
  const i: CheckCardIo = {
    readStdin: () => stdin,
    out: (t) => out.push(t),
    err: (t) => err.push(t),
  };
  return { i, out, err };
}

describe("runCheckCard", () => {
  it("exits 0 for a valid card on stdin and says approved", () => {
    const t = io(card("T-0001"));
    expect(runCheckCard("-", {}, t.i)).toBe(0);
    expect(t.out.join()).toContain("valid, approved");
  });
  it("exits 1 and lists errors for a broken card", () => {
    const t = io("# nothing here\n");
    expect(runCheckCard("-", {}, t.i)).toBe(1);
    expect(t.out.join()).toMatch(/error/);
    expect(t.out.join()).toMatch(/error\(s\)/);
  });
  it("a draft is valid but not approved", () => {
    const t = io(card("T-0001", "draft"));
    expect(runCheckCard("-", {}, t.i)).toBe(0);
    expect(t.out.join()).toContain("not approved");
  });
  it("a missing file is one error, exit 1", () => {
    const t = io();
    expect(runCheckCard("no-such-card-file.md", {}, t.i)).toBe(1);
    expect(t.out.join()).toContain("cannot read");
  });
  it("refuses card text passed as the path", () => {
    const t = io();
    expect(runCheckCard("a\nb", {}, t.i)).toBe(1);
    expect(t.err.join()).toContain("file path");
  });
  it("--json prints one object with ok, errors and warnings", () => {
    const t = io(card("T-0001"));
    expect(runCheckCard("-", { json: true }, t.i)).toBe(0);
    const j = JSON.parse(t.out.join()) as Record<string, unknown>;
    expect(j).toMatchObject({ ok: true, approved: true, id: "T-0001" });
    expect(j.errors).toEqual([]);
  });
  it("renders warnings without failing the card", () => {
    const text = card("T-0001").replace("format: 2\n", "format: 2\nextra: 1\n");
    const t = io(text);
    expect(runCheckCard("-", {}, t.i)).toBe(0);
    expect(t.out.join()).toContain("warning");
  });
});
