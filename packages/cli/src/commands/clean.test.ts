import { describe, expect, it } from "vitest";

import type { LoopInput, PullRef } from "@arynbht/rachetari-runner";

import { type CleanEnv, runClean, sweepMergedCards } from "./clean.js";

const MERGED = "a".repeat(40);

/** A repo with two card branches on origin whose PRs were merged. */
function world(over: Partial<CleanEnv> = {}, fetchCode = 0) {
  const calls: string[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const pull = (id: string): PullRef => ({
    number: Number(id.slice(2)),
    state: "MERGED",
    headRefName: `card/${id}`,
    headRefOid: MERGED,
    baseRefName: "develop",
  });
  const env: CleanEnv = {
    git: {
      run: (args) => {
        calls.push(args.join(" "));
        const stdout =
          args[0] === "for-each-ref" && args.at(-1) === "refs/remotes/origin/"
            ? ["T-1", "T-2"]
                .map(
                  (id) =>
                    `${MERGED} 2026-12-09 refs/remotes/origin/card/${id}\n`,
                )
                .join("")
            : "";
        const code = args[0] === "fetch" ? fetchCode : 0;
        return Promise.resolve({ code, stdout, stderr: "", timedOut: false });
      },
    },
    fs: { readText: () => Promise.reject(new Error("no file")) },
    listPulls: () => Promise.resolve([pull("T-1"), pull("T-2")]),
    out: (t) => void out.push(t),
    err: (t) => void err.push(t),
    ...over,
  };
  const pushes = () => calls.filter((c) => c.startsWith("push"));
  return { env, out, err, pushes };
}

describe("runClean", () => {
  it("only lists without --go, and deletes with it", async () => {
    const w = world();
    expect(await runClean("/r", {}, w.env)).toBe(0);
    expect(w.out.join("")).toContain("would delete (2):");
    expect(w.out.join("")).toContain("card/T-1  (PR #1 merged)");
    expect(w.pushes()).toEqual([]);
    expect(await runClean("/r", { go: true }, w.env)).toBe(0);
    expect(w.pushes()).toHaveLength(1);
  });
  it("deletes nothing when the pull requests or origin can't be read", async () => {
    const noPrs = world({ listPulls: () => Promise.resolve(undefined) });
    expect(await runClean("/r", { go: true }, noPrs.env)).toBe(1);
    expect(noPrs.err.join("")).toContain("list the pull requests");
    const offline = world({}, 1);
    expect(await runClean("/r", { go: true }, offline.env)).toBe(1);
    expect([...noPrs.pushes(), ...offline.pushes()]).toEqual([]);
  });
});

describe("sweepMergedCards", () => {
  it("removes merged cards before a run, but not the run's own", async () => {
    const w = world();
    await sweepMergedCards(w.env, {
      repoPath: "/r",
      cards: [{ cardId: "T-2" }] as LoopInput["cards"],
      config: { riskPaths: {} },
    });
    expect(w.err.join("")).toContain("cleaned up merged cards: card/T-1\n");
    expect(w.pushes()[0]).toContain(":refs/heads/card/T-1");
    expect(w.pushes()[0]).not.toContain("T-2");
  });
});
