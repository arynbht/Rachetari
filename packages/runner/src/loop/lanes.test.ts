import { describe, expect, it } from "vitest";

import type { Outcome } from "../pipeline/types.js";
import type { PreflightInput } from "../preflight/types.js";
import {
  ends,
  laneCard as card,
  laneInput as input,
  laneWorld,
  merged,
  MIN,
  mostAtOnce,
  together,
} from "./lane-fakes.js";
import { scopesOverlap } from "./lanes.js";
import { resume, runLoop } from "./run-loop.js";
import { parseRunState } from "./store.js";
import type { LoopInput, RunState } from "./types.js";

const held = (reason: string): Outcome => ({
  kind: "held",
  reason: reason as never,
  detail: "d",
});
const go = (w: ReturnType<typeof laneWorld>, i: LoopInput) =>
  w.clock.run(runLoop(w.deps, i));
const RUN_JSON = "/r/app/.rachetari/run.json";

describe("scopesOverlap", () => {
  it.each([
    ["the same file", "src/a.ts", "src/a.ts"],
    ["a file in a folder", "src/", "src/a.ts"],
    ["a folder without its slash", "src", "src/deep/a.ts"],
    ["a file under a glob's folder", "src/**/*.ts", "src/deep/a.ts"],
    ["two globs in one folder, whatever they match", "src/*.css", "src/*.ts"],
    ["a glob from the root", "**/*.test.ts", "docs/a.md"],
    ["a negated glob", "!src/**", "docs/a.md"],
    ["other slashes and case", "Src\\A.ts", "./src/a.ts"],
    ["a path that climbs", "src/../docs/a.md", "lib/a.ts"],
    ["a route folder read as a glob", "app/[id]/page.tsx", "app/i/page.tsx"],
    ["braces", "src/{a,b}/x.ts", "src/b/x.ts"],
  ])("%s overlaps", (_name, a, b) => {
    expect(scopesOverlap([a], [b])).toBe(true);
    expect(scopesOverlap(["other/x.ts", b], [a])).toBe(true);
  });

  it.each([
    ["two files", "src/a.ts", "src/b.ts"],
    ["a name that starts like another", "src/app", "src/app-shell/a.ts"],
    ["globs in different folders", "src/a/**", "src/b/*.ts"],
    ["route groups, which are plain names", "app/(in)/a.ts", "app/(out)/a.ts"],
  ])("%s do not", (_name, a, b) => {
    expect(scopesOverlap([a], [b])).toBe(false);
  });

  it("a card that names no file is taken to overlap", () => {
    expect(scopesOverlap([], ["src/a.ts"])).toBe(true);
  });
});

describe("cards side by side", () => {
  it("three independent cards run at the same time, a fourth when a lane is free", async () => {
    const w = laneWorld({ minutes: { a: 10, b: 20, c: 30, d: 10 } });
    const sum = await go(w, input(["a", "b", "c", "d"].map((i) => card(i))));
    expect(together(w.span("a"), w.span("b"))).toBe(true);
    expect(together(w.span("b"), w.span("c"))).toBe(true);
    expect(w.span("d")?.from).toBe(10 * MIN);
    expect(mostAtOnce(w.spans)).toBe(3);
    expect(w.clock.now()).toBe(30 * MIN);
    expect(ends(sum)).toEqual(["merged", "merged", "merged", "merged"]);
    expect(sum.usage).toEqual({ cards: 4, reviewableLines: 400 });
  });

  it("two cards that end together don't write the run's state over each other", async () => {
    const w = laneWorld();
    await go(w, input(["a", "b", "c"].map((i) => card(i))));
    expect(w.overlappingWrites).toEqual([]);
  });

  it("cards whose files overlap never do; the next that can goes first", async () => {
    const w = laneWorld();
    const shares = card("b", { filesInScope: ["src/a/x.ts"] });
    await go(w, input([card("a"), shares, card("c")]));
    expect(w.order()).toEqual(["a", "c", "b"]);
    expect(together(w.span("a"), w.span("b"))).toBe(false);
    expect(together(w.span("a"), w.span("c"))).toBe(true);
  });

  it("a card waits for the cards it depends on, directly or through another", async () => {
    const w = laneWorld();
    await go(
      w,
      input([
        card("a"),
        card("b", { dependsOn: ["a"] }),
        card("c", { dependsOn: ["b"] }),
        card("d"),
      ]),
    );
    expect(w.order()).toEqual(["a", "d", "b", "c"]);
    expect(w.span("b")?.from).toBeGreaterThanOrEqual(w.span("a")!.to);
    expect(w.span("c")?.from).toBeGreaterThanOrEqual(w.span("b")!.to);
  });

  it("a held card holds only the cards that depend on it", async () => {
    const w = laneWorld({ outcomes: { a: held("stop-and-ask") } });
    const sum = await go(
      w,
      input([
        card("a"),
        card("b", { dependsOn: ["a"] }),
        card("c"),
        card("d", { dependsOn: ["b"] }),
      ]),
    );
    expect(ends(sum)).toEqual([
      "stop-and-ask",
      "parent-held",
      "merged",
      "parent-held",
    ]);
    expect(w.order()).toEqual(["a", "c"]);
  });

  it("cards that wait on each other are held, not waited for", async () => {
    const w = laneWorld();
    const sum = await go(
      w,
      input([card("a", { dependsOn: ["b"] }), card("b", { dependsOn: ["a"] })]),
    );
    expect(ends(sum)).toEqual(["parent-held", "parent-held"]);
  });

  it("with the judge at the end, no review starts before the last build is done", async () => {
    const w = laneWorld({ minutes: { a: 10, b: 30, c: 20 } });
    w.deps.buildCardFn = async (_d, i) => {
      await w.work(i.cardId);
      return {
        stage: "pre-checked",
        session: {
          cardId: i.cardId,
          deliver: () => Promise.reject(new Error("not used")),
          judgeAndDeliver: async () => {
            await w.work(`judge ${i.cardId}`);
            return w.resultOf(i.cardId);
          },
        },
      };
    };
    const later = card("d", { dependsOn: ["a"] });
    const cards = [card("a"), card("b"), card("c"), later];
    const sum = await go(
      w,
      input(cards, { config: { riskPaths: {}, review: "end" } }),
    );
    const builds = ["a", "b", "c"].map((i) => w.span(i)!);
    const judges = ["a", "b", "c"].map((i) => w.span(`judge ${i}`)!);
    expect(mostAtOnce(builds)).toBe(3);
    expect(mostAtOnce(judges)).toBe(3);
    const built = Math.max(...builds.map((s) => s.to));
    expect(Math.min(...judges.map((s) => s.from))).toBeGreaterThanOrEqual(
      built,
    );
    expect(w.span("d")?.from).toBeGreaterThanOrEqual(
      Math.max(...judges.map((s) => s.to)),
    );
    expect(ends(sum)).toEqual(["merged", "merged", "merged", "merged"]);
  });
});

describe("one lane", () => {
  it("runs independent cards one after another, in order, as before", async () => {
    const w = laneWorld();
    const cards = ["a", "b", "c"].map((i) => card(i));
    const sum = await go(w, input(cards, { lanes: 1 }));
    expect(w.order()).toEqual(["a", "b", "c"]);
    expect(mostAtOnce(w.spans)).toBe(1);
    expect(sum.state.lanes).toBe(1);
    expect(w.usages.map((u) => u.runningAgents)).toEqual([0, 0, 0]);
    // They merge by themselves, so there is nothing for the owner to read.
    expect(w.usages.map((u) => u.reviewableLines)).toEqual([0, 0, 0]);
    const order = w.events.map((e) => ("cardId" in e ? e.cardId : e.type));
    expect(order.join("")).toMatch(/^a+b+c+run-stopped$/);
  });
});

describe("budgets with cards going", () => {
  const five = ["a", "b", "c", "d", "e"].map((i) => card(i));

  it("never starts more cards than the cap could still deliver", async () => {
    const w = laneWorld();
    const sum = await go(w, input(five, { limits: { maxCards: 2 } }));
    expect(w.order()).toEqual(["a", "b"]);
    expect(sum.stopReason).toBe("card-cap");
    expect(sum.usage.cards).toBe(2);
  });

  it("gives a held card's place under the cap to the next one", async () => {
    const w = laneWorld({ outcomes: { a: held("review-blocked") } });
    const sum = await go(w, input(five, { limits: { maxCards: 2 } }));
    expect(w.order()).toEqual(["a", "b", "c"]);
    expect(sum.usage.cards).toBe(2);
  });

  const spentAt =
    (lines: number) =>
    ({ usage }: PreflightInput) =>
      usage.reviewableLines >= lines
        ? {
            ok: false,
            results: [
              {
                id: "review-budget",
                status: "fail" as const,
                reason: "line budget used",
                spent: true as const,
              },
            ],
          }
        : { ok: true, results: [] };

  it("counts the lines cards going may still add, and stops where one lane does", async () => {
    const run = async (lanes: number) => {
      const pr: Outcome = { kind: "pr-opened", url: "u" };
      const w = laneWorld({
        preflight: spentAt(400),
        outcomes: { a: pr, b: pr, c: pr, d: pr, e: pr },
      });
      const forOwner = five.map((c) => ({ ...c, gate: "needs-you" as const }));
      const sum = await go(w, input(forOwner, { lanes }));
      return { w, sum };
    };
    const one = await run(1);
    const three = await run(3);
    expect(three.sum.stopReason).toBe("review-budget");
    expect(three.sum.usage).toEqual(one.sum.usage);
    // 300 planned lines each: two cards could reach 400, so a third waits.
    expect(mostAtOnce(three.w.spans)).toBe(2);
  });

  it("the time cap starts nothing more and lets the cards going finish", async () => {
    const w = laneWorld({ minutes: { a: 10, b: 40, c: 40 } });
    const sum = await go(w, input(five, { limits: { maxMinutes: 5 } }));
    expect(w.order()).toEqual(["a", "b", "c"]);
    expect(sum.stopReason).toBe("time-cap");
    expect(ends(sum).slice(0, 3)).toEqual(["merged", "merged", "merged"]);
  });

  it("a usage limit starts nothing more; other cards finish, and the stopped one resumes", async () => {
    const limit: Outcome = {
      kind: "stopped",
      reason: "usage-limit",
      detail: "limit",
    };
    const w = laneWorld({ minutes: { a: 5 }, outcomes: { a: limit } });
    const sum = await go(w, input(five));
    expect(w.order()).toEqual(["a", "b", "c"]);
    expect(sum.stopReason).toBe("usage-limit");
    expect(sum.state.cards.map((c) => c.status)).toEqual([
      "running",
      "done",
      "done",
      "pending",
      "pending",
    ]);
  });
});

describe("room on the machine", () => {
  const noSlot = {
    ok: false,
    results: [{ id: "slots", status: "fail" as const, reason: "no RAM" }],
  };

  it("a card without room waits for a lane instead of being held", async () => {
    const w = laneWorld({
      preflight: (i) =>
        i.usage.runningAgents >= 2 ? noSlot : { ok: true, results: [] },
    });
    const sum = await go(w, input(["a", "b", "c"].map((i) => card(i))));
    expect(mostAtOnce(w.spans)).toBe(2);
    expect(w.span("c")?.from).toBeGreaterThanOrEqual(w.span("a")!.to);
    expect(ends(sum)).toEqual(["merged", "merged", "merged"]);
    expect(sum.state.cards[2]?.recovered).toBeUndefined();
  });

  it("looks again each minute, since a busy CPU may only be a spike", async () => {
    const w = laneWorld({
      preflight: (i) =>
        i.usage.runningAgents === 1 && w.clock.now() < 90_000
          ? noSlot
          : { ok: true, results: [] },
    });
    await go(w, input([card("a"), card("b")]));
    expect(w.span("b")?.from).toBe(2 * MIN);
  });
});

describe("a run killed with three cards going", () => {
  it("resumes all three, still side by side and in the lanes it had", async () => {
    const w = laneWorld();
    const cards = ["a", "b", "c", "d"].map((i) => card(i));
    let saved: RunState | undefined;
    const killed = runLoop(w.deps, input(cards, { lanes: 3 }));
    // The process dies five minutes in: nothing after this is on disk.
    await w.clock.run(
      w.clock
        .sleep(5 * MIN)
        .then(() => void (saved = parseRunState(w.files.get(RUN_JSON)))),
    );
    expect(saved?.status).toBe("running");
    expect(saved?.cards.map((c) => c.status)).toEqual([
      "running",
      "running",
      "running",
      "pending",
    ]);

    const again = laneWorld();
    const sum = await again.clock.run(resume(again.deps, input(cards), saved!));
    expect(mostAtOnce(again.spans)).toBe(3);
    expect(again.order().sort()).toEqual(["a", "b", "c", "d"]);
    expect(ends(sum)).toEqual(["merged", "merged", "merged", "merged"]);
    expect(sum.state.lanes).toBe(3);
    await w.clock.run(killed);
  });

  it("takes each card up at the step it was on", async () => {
    const w = laneWorld();
    w.deps.attachCardFn = (_d, i) =>
      Promise.resolve({
        cardId: i.cardId,
        deliver: () => Promise.reject(new Error("not used")),
        judgeAndDeliver: async () => {
          await w.work(`judge ${i.cardId}`);
          return w.resultOf(i.cardId);
        },
      });
    const at = (id: string, step: string) => ({
      card: card(id),
      status: "running",
      step,
      ...(step === "cleanup" ? { outcome: merged } : {}),
    });
    const state = parseRunState(
      JSON.stringify({
        v: 1,
        runId: "r",
        startedAt: 0,
        status: "running",
        usage: { cards: 1, reviewableLines: 100 },
        lanes: 2,
        cards: [at("a", "cleanup"), at("b", "pre-checked"), at("c", "run")],
      }),
    )!;
    const sum = await w.clock.run(
      resume(w.deps, input(state.cards.map((c) => c.card)), state),
    );
    expect(w.order()).toEqual(["judge b", "c"]);
    expect(together(w.span("judge b"), w.span("c"))).toBe(true);
    expect(sum.state.lanes).toBe(2);
    expect(sum.usage.cards).toBe(3);
  });
});

describe("a card that breaks the run", () => {
  it("starts nothing more, lets the others end and be saved, then fails", async () => {
    const w = laneWorld({ minutes: { a: 5, b: 10, c: 10 } });
    const run = w.deps.runCardFn!;
    w.deps.runCardFn = async (d, i) => {
      const r = await run(d, i);
      if (i.cardId === "a") throw new Error("disk full");
      return r;
    };
    const cards = ["a", "b", "c", "d"].map((i) => card(i));
    await expect(go(w, input(cards))).rejects.toThrow("disk full");
    expect(w.order()).toEqual(["a", "b", "c"]);
    const saved = parseRunState(w.files.get(RUN_JSON));
    expect(saved?.cards.map((c) => c.status)).toEqual([
      "running",
      "done",
      "done",
      "pending",
    ]);
  });
});
