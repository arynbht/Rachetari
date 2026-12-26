import { describe, expect, it } from "vitest";

import {
  baseMoved,
  claudeJson,
  fakeGit,
  fakePipelineDeps,
  fakeProc,
  type GitRule,
  ok,
} from "./fakes.js";
import { runCard } from "./run-card.js";
import type { RunEvent } from "./types.js";

// Before delivery the base is merged in and the checks run again, unless they already
// passed on exactly that tree.

const approve = JSON.stringify({ approved: true, findings: [] });

async function deliver(extra: GitRule[] = [], onReview?: () => void) {
  const { git, calls } = fakeGit([
    ...extra,
    [(a) => a[0] === "diff", ok("M\tsrc/a.ts")],
    [(a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref", ok("develop\n")],
    [(a) => a[0] === "rev-parse", ok("sha1\n")],
  ]);
  let checks = 0;
  const { proc } = fakeProc((s) => {
    if (s.bin !== "claude") {
      checks += 1;
      return {};
    }
    const review = s.input?.includes("Commit to review") === true;
    if (review) onReview?.();
    return { stdout: claudeJson({ result: review ? approve : "built" }) };
  });
  const events: RunEvent[] = [];
  const r = await runCard(
    fakePipelineDeps(git, proc, { emit: (e) => events.push(e) }),
    {
      repoPath: "/r/app",
      cardId: "c1",
      cardPath: "CARD.md",
      filesInScope: ["src/"],
      gate: "low",
      platform: "linux",
      config: { riskPaths: {} },
    },
  );
  expect(r.outcome.kind).toBe("merged");
  return {
    passes: checks / 3,
    merges: calls
      .filter((c) => c.args[0] === "merge" && c.args[1] === "--no-edit")
      .map((c) => c.args[2]),
    said: events.some(
      (e) => e.type === "note" && /not run again/.test(e.detail),
    ),
  };
}

describe("the checks before delivery", () => {
  it("are not run again when the base has not moved since they passed, and it says so", async () => {
    expect(await deliver()).toMatchObject({ passes: 1, said: true });
  });

  it("run again when merging the base in gave the card a new commit", async () => {
    expect(await deliver(baseMoved())).toMatchObject({
      passes: 2,
      said: false,
    });
  });

  it("run again when the card has uncommitted changes since", async () => {
    let status = "";
    const r = await deliver(
      [
        [
          (a, cwd) => a[0] === "status" && cwd.includes(".wt"),
          () => ({ stdout: status }),
        ],
      ],
      () => (status = " M src/a.ts\n"),
    );
    expect(r.passes).toBe(2);
  });

  it("run again when the same commit is measured from another point of the base", async () => {
    let fork = "base1\n";
    const r = await deliver(
      [
        [
          (a) => a[0] === "merge-base" && a[1] !== "--is-ancestor",
          () => ({ stdout: fork }),
        ],
      ],
      () => (fork = "base2\n"),
    );
    expect(r.passes).toBe(2);
  });

  it("see what the local base has and origin lacks, since the card is merged onto that", async () => {
    const localAhead: GitRule = [
      (a) => a[0] === "merge-base" && a[2] === "develop" && a[3] === "HEAD",
      { code: 1 },
    ];
    const r = await deliver([localAhead, ...baseMoved()]);
    expect(r.merges).toEqual(["origin/develop", "develop"]);
    expect(r.passes).toBe(2);
  });
});
