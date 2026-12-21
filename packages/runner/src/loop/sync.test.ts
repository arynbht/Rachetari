import { describe, expect, it } from "vitest";

import { fakeGit } from "../pipeline/fakes.js";
import { syncDevelop } from "./repush.js";

const cmds = (calls: Array<{ args: string[] }>) =>
  calls.map((c) => c.args.join(" "));
const input = { repoPath: "/r", base: "develop" };
const isAnc = (from: string, to: string) => (a: string[]) =>
  a[0] === "merge-base" && a[2] === from && a[3] === to;

describe("syncDevelop", () => {
  it.each(["main", "staging", "feature/x", ""])(
    "refuses %j with no git call",
    async (base) => {
      const { git, calls } = fakeGit();
      expect((await syncDevelop(git, { ...input, base })).status).toBe(
        "refused",
      );
      expect(calls).toHaveLength(0);
    },
  );

  it("is up to date when local develop contains origin/develop", async () => {
    const { git, calls } = fakeGit();
    expect((await syncDevelop(git, input)).status).toBe("up-to-date");
    expect(cmds(calls)).toEqual([
      "fetch origin develop",
      "merge-base --is-ancestor origin/develop develop",
    ]);
  });

  it("reports a failed or timed out fetch and does nothing else", async () => {
    const { git, calls } = fakeGit([
      [(a) => a[0] === "fetch", { code: 1, timedOut: true, stderr: "slow" }],
    ]);
    const r = await syncDevelop(git, input);
    expect(r.status).toBe("fetch-failed");
    expect(r.detail).toMatch(/timed out/);
    expect(calls).toHaveLength(1);
  });

  it("reports behind as diverged without fast-forward, never pushes", async () => {
    const { git, calls } = fakeGit([
      [isAnc("origin/develop", "develop"), { code: 1 }],
    ]);
    const r = await syncDevelop(git, input);
    expect(r.status).toBe("diverged");
    expect(r.detail).toMatch(/behind/);
    expect(cmds(calls).some((c) => c.startsWith("push"))).toBe(false);
  });

  it("fast-forwards a behind develop when asked and develop is checked out", async () => {
    const { git, calls } = fakeGit([
      [isAnc("origin/develop", "develop"), { code: 1 }],
      [(a) => a[0] === "rev-parse", { stdout: "develop\n" }],
    ]);
    const r = await syncDevelop(git, { ...input, fastForward: true });
    expect(r.status).toBe("fast-forwarded");
    expect(cmds(calls)).toContain("merge --ff-only origin/develop");
  });

  it("does not fast-forward when another branch is checked out", async () => {
    const { git, calls } = fakeGit([
      [isAnc("origin/develop", "develop"), { code: 1 }],
      [(a) => a[0] === "rev-parse", { stdout: "feature\n" }],
    ]);
    const r = await syncDevelop(git, { ...input, fastForward: true });
    expect(r.status).toBe("diverged");
    expect(cmds(calls).some((c) => c.startsWith("merge --ff-only"))).toBe(
      false,
    );
  });

  it("reports a true divergence", async () => {
    const { git } = fakeGit([
      [isAnc("origin/develop", "develop"), { code: 1 }],
      [isAnc("develop", "origin/develop"), { code: 1 }],
    ]);
    const r = await syncDevelop(git, { ...input, fastForward: true });
    expect(r.status).toBe("diverged");
    expect(r.detail).toMatch(/diverged/);
  });
});
