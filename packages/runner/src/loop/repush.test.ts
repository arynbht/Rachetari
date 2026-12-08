import { describe, expect, it } from "vitest";

import { fakeGit } from "../pipeline/fakes.js";
import { mayRepush, repushDevelop } from "./repush.js";

const has = (a: string[], ...w: string[]) => w.every((x) => a.includes(x));
const cmds = (calls: Array<{ args: string[] }>) =>
  calls.map((c) => c.args.join(" "));
const input = { repoPath: "/r", base: "develop", mergeSha: "m1" };

describe("repushDevelop", () => {
  it.each(["main", "staging", "feature/x", "refit/4.9", "Develop", ""])(
    "refuses %j with no git call",
    async (base) => {
      const { git, calls } = fakeGit();
      const r = await repushDevelop(git, { ...input, base });
      expect(r.status).toBe("refused");
      expect(calls).toHaveLength(0);
      expect(mayRepush(base)).toBe(false);
    },
  );

  it("fetches, verifies, and pushes a local-only fast-forward with a plain push", async () => {
    const { git, calls } = fakeGit([
      [
        (a) => has(a, "merge-base", "origin/develop") && a[2] === "m1",
        { code: 1 },
      ],
    ]);
    const r = await repushDevelop(git, input);
    expect(r.status).toBe("pushed");
    const c = cmds(calls);
    expect(c[0]).toBe("fetch origin develop");
    expect(c).toContain("merge-base --is-ancestor m1 develop");
    expect(c).toContain("merge-base --is-ancestor origin/develop develop");
    expect(c.at(-1)).toBe("push origin develop");
    expect(c.join(" ")).not.toMatch(/--force|-f\b|--delete|main|staging/);
  });

  it("does nothing when origin/develop already has the merge", async () => {
    const { git, calls } = fakeGit();
    const r = await repushDevelop(git, input);
    expect(r.status).toBe("already-pushed");
    expect(cmds(calls).some((x) => x.startsWith("push"))).toBe(false);
  });

  it("holds without pushing when origin/develop has diverged", async () => {
    const { git, calls } = fakeGit([
      [(a) => a[2] === "m1" && a[3] === "origin/develop", { code: 1 }],
      [(a) => a[2] === "origin/develop", { code: 1 }],
    ]);
    const r = await repushDevelop(git, input);
    expect(r.status).toBe("held");
    expect(r.detail).toMatch(/diverged/);
    expect(cmds(calls).some((x) => x.startsWith("push"))).toBe(false);
  });

  it("holds when local develop lacks the merge commit", async () => {
    const { git, calls } = fakeGit([
      [(a) => a[2] === "m1" && a[3] === "develop", { code: 1 }],
    ]);
    const r = await repushDevelop(git, input);
    expect(r.status).toBe("held");
    expect(cmds(calls).some((x) => x.startsWith("push"))).toBe(false);
  });

  it("holds and pushes nothing when the fetch fails or times out", async () => {
    const { git, calls } = fakeGit([
      [(a) => a[0] === "fetch", { code: 1, timedOut: true, stderr: "slow" }],
    ]);
    const r = await repushDevelop(git, input);
    expect(r.status).toBe("held");
    expect(r.detail).toMatch(/timed out/);
    expect(cmds(calls)).toEqual(["fetch origin develop"]);
  });

  it("holds when the push itself fails", async () => {
    const { git } = fakeGit([
      [(a) => a[2] === "m1" && a[3] === "origin/develop", { code: 1 }],
      [(a) => a[0] === "push", { code: 1, stderr: "rejected" }],
    ]);
    const r = await repushDevelop(git, input);
    expect(r.status).toBe("held");
  });
});
