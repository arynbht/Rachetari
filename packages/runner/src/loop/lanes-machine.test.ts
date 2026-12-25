import { describe, expect, it } from "vitest";

import {
  baseMoved,
  claudeJson,
  fakeGit,
  fakePipelineDeps,
} from "../pipeline/fakes.js";
import type { GitRunner } from "../preflight/types.js";
import type { ProcessRunner } from "../pipeline/types.js";
import { worktreePath } from "../pipeline/worktree.js";
import {
  ends,
  laneCard as card,
  laneInput as input,
  laneWorld,
  MIN,
  mostAtOnce,
  type Span,
} from "./lane-fakes.js";
import type { ProcessTable, ProcInfo } from "./leftovers.js";
import { createRamUse } from "./ram-use.js";
import { runLoop } from "./run-loop.js";
import { parseRunState } from "./store.js";

// What cards going side by side share: the main checkout, the machine's processes, its RAM.

const REPO = "/r/app";
const OWNER: ProcInfo = { pid: 5, ppid: 1, cmd: "editor" };

/** A process table that answers from `live` and records what is killed. */
function machine() {
  const m = {
    unkillable: false,
    live: [OWNER],
    killed: [] as number[],
    ports: {} as Record<number, number>,
  };
  const procs: ProcessTable = {
    processes: () => Promise.resolve([...m.live]),
    listeners: () =>
      Promise.resolve(
        m.live.flatMap((p) => {
          const port = m.ports[p.pid];
          return port === undefined ? [] : [{ pid: p.pid, port }];
        }),
      ),
    killTree: (pid) => {
      m.killed.push(pid);
      if (!m.unkillable)
        m.live = m.live.filter((p) => p.pid !== pid && p.ppid !== pid);
      return Promise.resolve();
    },
  };
  return { m, procs };
}

/**
 * Cards whose work is one agent process each, spawned as `pids` says, which leaves
 * `leaves` behind when it ends.
 */
function agentsWorld(
  minutes: Record<string, number>,
  pids: Record<string, number>,
  leaves: Record<string, ProcInfo[]>,
) {
  const w = laneWorld({ minutes });
  const { m, procs } = machine();
  w.deps.procs = procs;
  w.deps.pipeline.proc = {
    async run(spec) {
      const id = spec.args[0]!;
      const pid = pids[id]!;
      m.live.push({ pid, ppid: 1, cmd: `claude -p ${id}` });
      spec.onSpawn?.(pid);
      await w.work(id);
      m.live = m.live.filter((p) => p.pid !== pid);
      m.live.push(...(leaves[id] ?? []));
      return { code: 0, stdout: "", stderr: "", timedOut: false };
    },
  };
  w.deps.runCardFn = async (d, i) => {
    await d.proc.run({
      bin: "claude",
      args: [i.cardId],
      cwd: worktreePath(REPO, i.cardId),
      timeoutMs: 1,
    });
    return w.resultOf(i.cardId);
  };
  return { w, m };
}

describe("a card's sweep beside other cards", () => {
  it("stops what that card left and nothing of a card still going", async () => {
    const wtA = worktreePath(REPO, "T-1");
    const { w, m } = agentsWorld(
      { "T-1": 10, "T-2": 30, "T-10": 30 },
      { "T-1": 100, "T-2": 200, "T-10": 300 },
      { "T-1": [{ pid: 101, ppid: 100, cmd: `node ${wtA}/vite.js` }] },
    );
    const run = runLoop(
      w.deps,
      input([card("T-1"), card("T-2"), card("T-10")]),
    );
    // Under way in the other two lanes while the first card is swept: a server of each,
    // one that names the first card's worktree, and one whose path only starts like it.
    void w.clock.sleep(5 * MIN).then(() => {
      m.live.push(
        { pid: 201, ppid: 200, cmd: `rg needle ${wtA}` },
        {
          pid: 301,
          ppid: 1,
          cmd: `node ${worktreePath(REPO, "T-10")}/vite.js`,
        },
      );
    });
    let atSweep: number[] = [];
    void w.clock.sleep(20 * MIN).then(() => (atSweep = [...m.killed]));
    const sum = await w.clock.run(run);
    expect(atSweep).toEqual([101]);
    expect(sum.state.cards[0]?.leftovers?.map((l) => l.pid)).toEqual([101]);
    expect(m.killed).not.toContain(OWNER.pid);
    // Each of the others is swept by its own card, when that ends.
    expect(sum.state.cards[1]?.leftovers?.map((l) => l.pid)).toEqual([201]);
    expect(sum.state.cards[2]?.leftovers?.map((l) => l.pid)).toEqual([301]);
  });

  it("gives a pid used again to the card that has it now, so that card's leftovers go", async () => {
    // Card a's first agent was pid 100. Card d's gets the same pid while a's second runs.
    const { w, m } = agentsWorld(
      { a: 5, "a-again": 30, b: 40, c: 8, d: 5 },
      { a: 100, "a-again": 110, b: 200, c: 300, d: 100 },
      { d: [{ pid: 101, ppid: 100, cmd: "node server.js" }] },
    );
    const runCard = w.deps.runCardFn!;
    w.deps.runCardFn = async (d, i) => {
      const r = await runCard(d, i);
      if (i.cardId === "a") await runCard(d, { ...i, cardId: "a-again" });
      return r;
    };
    const sum = await w.clock.run(
      runLoop(w.deps, input(["a", "b", "c", "d"].map((i) => card(i)))),
    );
    expect(w.span("d")!.to).toBeLessThan(w.span("a-again")!.to);
    expect(sum.state.cards[3]?.leftovers?.map((l) => l.pid)).toEqual([101]);
    expect(m.killed).toEqual([101]);
  });

  it("leaves a running card alone when an ended card's leftovers are swept again", async () => {
    const left = `node ${worktreePath(REPO, "a")}/vite.js`;
    const { w, m } = agentsWorld(
      { a: 5, b: 30, c: 6, d: 30, e: 5 },
      { a: 100, b: 200, c: 300, d: 400, e: 500 },
      { a: [{ pid: 101, ppid: 1, cmd: left }] },
    );
    m.ports = { 101: 5173 };
    m.unkillable = true;
    // What card a left ends by itself, and card b's own server gets its pid and port
    // before card c's end lets card e start, which sweeps card a's again.
    void w.clock.sleep(5.5 * MIN).then(() => {
      m.unkillable = false;
      m.killed = [];
      m.live = m.live.filter((p) => p.pid !== 101);
      m.live.push({ pid: 101, ppid: 200, cmd: left });
    });
    let killedBy20: number[] = [];
    let sweptBy20: unknown;
    const run = runLoop(
      w.deps,
      input(["a", "b", "c", "d", "e"].map((i) => card(i))),
    );
    void w.clock.sleep(20 * MIN).then(() => {
      killedBy20 = [...m.killed];
      const saved = w.files.get("/r/app/.rachetari/run.json") ?? "";
      sweptBy20 = parseRunState(saved)?.cards[0]?.sweep;
    });
    await w.clock.run(run);
    expect(killedBy20).toEqual([]);
    expect(sweptBy20).toEqual({ killed: 0, stillRunning: [], busyPorts: [] });
  });
});

describe("the RAM one card uses", () => {
  it("is its share of what the cards going take together", () => {
    let free = 20;
    const shares: number[] = [];
    const ram = createRamUse(
      () => free,
      (gb) => shares.push(gb),
    );
    ram.cardStarted();
    ram.cardStarted();
    ram.cardStarted();
    free = 11;
    ram.cardEnded();
    free = 14;
    ram.cardEnded();
    free = 17;
    ram.cardEnded();
    expect(shares).toEqual([3, 3, 3]);
  });
});

const WRITES =
  /^(worktree (add|remove|prune)|fetch|push|branch -|stash|tag|merge --(no-ff|ff-only|no-edit))/;

/** Git where a write takes 20 s and a look one, which says when each call ran and where. */
function slowGit(w: ReturnType<typeof laneWorld>, inner: GitRunner) {
  const calls: Array<Span & { cwd: string }> = [];
  const git: GitRunner = {
    async run(args, cwd) {
      const call = {
        id: args.join(" "),
        cwd: cwd.split("\\").join("/"),
        from: w.clock.now(),
        to: Infinity,
      };
      calls.push(call);
      await w.clock.sleep(WRITES.test(call.id) ? 20_000 : 1_000);
      call.to = w.clock.now();
      return inner.run(args, cwd);
    },
  };
  return { git, calls };
}

describe("deliveries, with the real pipeline", () => {
  /** Agents that take ten minutes and checks that take one; the base always moves. */
  async function deliver(ids: string[], moved = baseMoved) {
    const w = laneWorld();
    const checks: Span[] = [];
    const { git: base } = fakeGit([
      ...moved(),
      [(a) => a[0] === "rev-parse" && a.includes("--quiet"), { code: 1 }],
      [
        (a, cwd) => a[1] === "--abbrev-ref" && !cwd.includes(".wt"),
        { stdout: "develop\n" },
      ],
      [(a) => a[0] === "rev-parse", { stdout: "sha1\n" }],
      [(a) => a[0] === "rev-list", { stdout: "0\n" }],
      [
        (a) => a[0] === "diff" && a.includes("--numstat"),
        { stdout: "1\t0\tx\n" },
      ],
    ]);
    const { git, calls } = slowGit(w, base);
    const proc: ProcessRunner = {
      async run(s) {
        const id = s.cwd.split(/[\\/]/).at(-1)!;
        const span = { id, from: w.clock.now(), to: Infinity };
        if (s.bin !== "claude") checks.push(span);
        await w.clock.sleep(s.bin === "claude" ? 10 * MIN : MIN);
        span.to = w.clock.now();
        const review = s.input?.includes("Commit to review");
        const result = review ? '{"approved":true,"findings":[]}' : "built";
        const stdout = s.bin === "claude" ? claudeJson({ result }) : "";
        return { code: 0, stdout, stderr: "", timedOut: false };
      },
    };
    delete w.deps.runCardFn;
    w.deps.pipeline = fakePipelineDeps(git, proc, { now: w.clock.now });
    const sum = await w.clock.run(
      runLoop(
        w.deps,
        input(
          ids.map((i) => card(i)),
          { platform: "linux" },
        ),
      ),
    );
    return { sum, calls, checks };
  }

  it("take turns: from a card's base merge to its push, no other card's comes between", async () => {
    const ids = ["a", "b", "c"];
    const { sum, calls, checks } = await deliver(ids);
    expect(ends(sum)).toEqual(["merged", "merged", "merged"]);
    const deliveries = ids.map((id): Span => {
      const wt = `/r/app.wt/${id}`;
      const at = (test: (c: (typeof calls)[number]) => boolean) =>
        calls.find((c) => test(c))!;
      const into = at((c) => c.cwd.endsWith(wt) && c.id.startsWith("fetch"));
      const merge = at((c) => c.id === `merge --no-ff --no-edit card/${id}`);
      const push = at(
        (c) => c.id === "push origin develop" && c.from >= merge.to,
      );
      return { id, from: into.from, to: push.to };
    });
    expect(mostAtOnce(deliveries)).toBe(1);
    // Each was checked again inside its turn, on the base the others had moved.
    for (const d of deliveries)
      expect(
        checks.filter((c) => c.id === d.id && c.from >= d.from && c.to <= d.to),
      ).toHaveLength(3);
    // Building was side by side all the same.
    expect(mostAtOnce(checks)).toBeGreaterThan(1);
  });

  it("never two at once of what writes the main checkout, refs or the worktree list", async () => {
    const { calls } = await deliver(["a", "b", "c", "d"]);
    const writes = calls.filter((c) => WRITES.test(c.id));
    expect(writes.length).toBeGreaterThan(20);
    expect(mostAtOnce(writes)).toBe(1);
    // Nor does anything look at the main checkout while a merge is under way in it.
    const looks = calls.filter(
      (c) => c.id === "status --porcelain" && !c.cwd.includes(".wt"),
    );
    const merges = calls.filter((c) => c.id.startsWith("merge --no-ff"));
    expect(mostAtOnce([...looks, ...merges])).toBe(1);
  });
});

describe("a merge that failed on the main checkout, retried after another card merged", () => {
  it("is delivered again, base and checks included, instead of merged as it was", async () => {
    const w = laneWorld();
    const inner = w.deps.pipeline.git;
    w.deps.pipeline.git = {
      run: (a, cwd) =>
        a[0] === "merge-base" && a[2] === "develop" && a[3] === "card/a"
          ? Promise.resolve({
              code: 1,
              stdout: "",
              stderr: "",
              timedOut: false,
            })
          : inner.run(a, cwd),
    };
    w.deps.runCardFn = (_d, i) =>
      Promise.resolve({
        ...w.resultOf(i.cardId),
        outcome: {
          kind: "held",
          reason: "develop-not-checked-out",
          detail: "uncommitted changes",
        },
        reviewedSha: "r1",
      });
    const delivered: string[] = [];
    w.deps.attachCardFn = (_d, i) =>
      Promise.resolve({
        cardId: i.cardId,
        judgeAndDeliver: () => Promise.reject(new Error("not used")),
        deliver: (sha) => {
          delivered.push(sha);
          return Promise.resolve(w.resultOf(i.cardId));
        },
      });
    const sum = await w.clock.run(runLoop(w.deps, input([card("a")])));
    expect(delivered).toEqual(["r1"]);
    expect(ends(sum)).toEqual(["merged"]);
    expect(w.calls.some((c) => c.args.includes("--no-ff"))).toBe(false);
  });
});
