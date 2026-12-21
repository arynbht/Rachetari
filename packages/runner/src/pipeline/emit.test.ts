import { describe, expect, it } from "vitest";
import { emitSafely } from "./emit.js";
import type { RunEvent } from "./types.js";

const event: RunEvent = { type: "note", cardId: "T-1", detail: "x" };

describe("emitSafely", () => {
  it("passes the event to the listener", () => {
    const seen: RunEvent[] = [];
    emitSafely((e) => seen.push(e), event);
    expect(seen).toEqual([event]);
  });

  it("survives a listener that throws, and no listener at all", () => {
    expect(() =>
      emitSafely(() => {
        throw new Error("listener broke");
      }, event),
    ).not.toThrow();
    expect(() => emitSafely(undefined, event)).not.toThrow();
  });
});
