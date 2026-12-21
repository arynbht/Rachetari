import { describe, expect, it } from "vitest";

import {
  claudeJson,
  fakeGit,
  fakePipelineDeps,
  fakeProc,
  ok,
} from "./fakes.js";
import { runCard } from "./run-card.js";
import type { ProcessSpec, RunEvent } from "./types.js";

const approve = JSON.stringify({ approved: true, findings: [] });
const reviewer = (s: ProcessSpec) =>
  s.input?.includes("Commit to review") === true;

function run(emit?: (e: RunEvent) => void) {
  const { git } = fakeGit([
    [(a) => a[0] === "diff", ok("M\tsrc/a.ts")],
    [(a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref", ok("develop\n")],
    [(a) => a[0] === "rev-parse", ok("sha1\n")],
  ]);
  const { proc } = fakeProc((s) =>
    s.bin === "claude"
      ? { stdout: claudeJson({ result: reviewer(s) ? approve : "built" }) }
      : {},
  );
  const deps = fakePipelineDeps(git, proc, emit ? { emit } : {});
  return runCard(deps, {
    repoPath: "/r/app",
    cardId: "c1",
    cardPath: "CARD.md",
    filesInScope: ["src/"],
    gate: "low",
    platform: "linux",
    config: { riskPaths: {} },
  });
}

describe("runCard events", () => {
  it("emits agent, check and verdict events in order", async () => {
    const events: RunEvent[] = [];
    const r = await run((e) => events.push(e));
    expect(r.outcome.kind).toBe("merged");
    expect(events.map((e) => e.type)).toEqual([
      "agent-started",
      "agent-finished",
      "check-finished",
      "agent-started",
      "agent-finished",
      "verdict",
      "check-finished",
    ]);
    expect(events[5]).toEqual({
      type: "verdict",
      cardId: "c1",
      approved: true,
      blocking: 0,
    });
  });

  it("a throwing listener does not change the outcome", async () => {
    const r = await run(() => {
      throw new Error("boom");
    });
    expect(r.outcome.kind).toBe("merged");
  });
});
