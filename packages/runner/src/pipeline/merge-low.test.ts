import { describe, expect, it } from "vitest";

import {
  claudeJson,
  fakeGit,
  type GitRule,
  fakePipelineDeps,
  fakeProc,
  ok,
} from "./fakes.js";
import { runCard } from "./run-card.js";
import type { CardRunInput } from "./types.js";

const input: CardRunInput = {
  repoPath: "/r/app",
  cardId: "c1",
  cardPath: "CARD.md",
  filesInScope: ["src/"],
  gate: "low",
  platform: "linux",
  config: { riskPaths: {} },
};
const approve = JSON.stringify({ approved: true, findings: [] });
type Rule = GitRule;

function run(extra: Rule[]) {
  const { git, calls } = fakeGit([
    ...extra,
    [(a) => a[0] === "diff", ok("M\tsrc/a.ts")],
    [(a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref", ok("develop\n")],
    [(a) => a[0] === "rev-parse", ok("sha1\n")],
  ]);
  const { proc } = fakeProc((s) =>
    s.bin === "claude"
      ? {
          stdout: claudeJson({
            result: s.input?.includes("Commit to review") ? approve : "built",
          }),
        }
      : {},
  );
  return runCard(fakePipelineDeps(git, proc), input).then((r) => ({
    r,
    cmds: calls.map((c) => c.args.join(" ")),
  }));
}
const originAhead: Rule = [
  (a) =>
    a[0] === "merge-base" && a[2] === "origin/develop" && a[3] === "develop",
  { code: 1 },
];

describe("low-card merge: fetch and fast-forward check before pushing develop", () => {
  it("fetches origin develop, then merges and pushes when it is contained", async () => {
    const { r, cmds } = await run([]);
    expect(r.outcome.kind).toBe("merged");
    const fetch = cmds.lastIndexOf("fetch origin develop");
    expect(fetch).toBeGreaterThan(-1);
    expect(fetch).toBeLessThan(cmds.findIndex((c) => c.includes("--no-ff")));
    expect(cmds.indexOf("push origin develop")).toBeGreaterThan(fetch);
  });

  it("fast-forwards develop when origin/develop moved, then merges and pushes", async () => {
    const { r, cmds } = await run([originAhead]);
    expect(r.outcome.kind).toBe("merged");
    const ff = cmds.indexOf("merge --ff-only origin/develop");
    expect(ff).toBeGreaterThan(-1);
    expect(ff).toBeLessThan(cmds.findIndex((c) => c.includes("--no-ff")));
  });

  it("holds when develop moved after the card's checks, so nothing unchecked is pushed", async () => {
    const { r, cmds } = await run([
      originAhead,
      [(a) => a[0] === "merge-base" && a[2] === "develop", { code: 1 }],
    ]);
    expect(r.outcome).toMatchObject({ kind: "held", reason: "push-failed" });
    expect(cmds).not.toContain("push origin develop");
  });

  it("checks the card against the fetched origin/develop before delivering", async () => {
    const { cmds } = await run([]);
    expect(cmds).toContain("merge --no-edit origin/develop");
  });

  it("holds, merges nothing and pushes nothing when develop has diverged", async () => {
    const { r, cmds } = await run([
      originAhead,
      [
        (a) =>
          a[0] === "merge-base" &&
          a[2] === "develop" &&
          a[3] === "origin/develop",
        { code: 1 },
      ],
    ]);
    expect(r.outcome).toMatchObject({ kind: "held", reason: "push-failed" });
    expect(r.outcome.kind === "held" && r.outcome.detail).toMatch(
      /not pushing develop/,
    );
    expect(cmds.some((c) => c.includes("--no-ff"))).toBe(false);
    expect(cmds.some((c) => c.startsWith("push"))).toBe(false);
  });

  it("holds when the fetch fails", async () => {
    const { r, cmds } = await run([
      [(a) => a[0] === "fetch" && a.length === 3, { code: 1, stderr: "net" }],
    ]);
    expect(r.outcome).toMatchObject({ kind: "held", reason: "push-failed" });
    expect(cmds.some((c) => c.startsWith("push"))).toBe(false);
  });
});

describe("low-card merge: the runner's own state is not a change", () => {
  it("merges with only .rachetari/ untracked in the main checkout (WorkStep run, dinner test PR 1)", async () => {
    const { r } = await run([
      [
        (a) => a[0] === "status" && a[1] === "--porcelain",
        ok("?? .rachetari/\n"),
      ],
    ]);
    expect(r.outcome.kind).toBe("merged");
  });

  it("still holds on a real uncommitted change, and names it", async () => {
    const { r } = await run([
      [
        (a, cwd) => a[0] === "status" && cwd === "/r/app",
        ok("?? .rachetari/\n M src/app.ts\n"),
      ],
    ]);
    expect(r.outcome).toMatchObject({
      kind: "held",
      reason: "develop-not-checked-out",
      detail: "main checkout has uncommitted changes, first:  M src/app.ts",
    });
  });
});
