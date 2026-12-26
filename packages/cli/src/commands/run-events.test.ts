import { describe, expect, it } from "vitest";

import { eventLine } from "./run.js";

describe("the line a run prints as an agent starts", () => {
  it("names the skills it was given, or says none were named", () => {
    const started = {
      type: "agent-started",
      cardId: "T-1",
      role: "builder",
    } as const;
    expect(eventLine({ ...started, skills: ["ui/taste", "ui/redesign"] })).toBe(
      "T-1: builder started (skills: ui/taste, ui/redesign)",
    );
    expect(eventLine(started)).toBe(
      "T-1: builder started (skills: none named)",
    );
  });
});
