// The shell starts, carries on and stops real runs: Rachetari's own command, real
// git, and a stand-in for `claude` (test/real-run-fixture.ts), so nothing is spent.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { CLI, realRun, type RealRun } from "../../../test/real-run-fixture";
import { readRun } from "../kit/run";
import { RunProcesses } from "../kit/run-process";
import { saveRunAnswer } from "./run-answer";
import { runEnv, RunStarter } from "./run-start";

const A = { id: "T-0001", title: "feat: the export button" };
const B = {
  id: "T-0002",
  title: "feat: the CSV writer",
  dependsOn: ["T-0001"],
};

let w: RealRun;
afterEach(() => {
  vi.unstubAllEnvs();
  w.remove();
});

function world(...cards: Parameters<typeof realRun>[0]) {
  w = realRun(cards);
  for (const [name, value] of Object.entries(w.env)) vi.stubEnv(name, value);
  const processes = new RunProcesses();
  return { processes, runs: new RunStarter(["node", CLI], processes) };
}

const view = () => readRun(w.repo);
const until = async (what: () => Promise<boolean>) => {
  for (const end = Date.now() + 40_000; !(await what());) {
    if (Date.now() > end)
      throw new Error(
        `never happened; the run said: ${readFileSync(join(w.repo, ".rachetari/shell-run.log"), "utf8")}`,
      );
    await new Promise((r) => setTimeout(r, 100));
  }
};
const finished = () =>
  until(async () => ((await view())?.status ?? "running") !== "running");

async function planOf(runs: RunStarter, resume = false) {
  const planned = await runs.plan(w.repo, resume);
  if (!planned.ok) throw new Error(planned.reason);
  return planned.plan;
}

describe.skipIf(process.platform === "win32")(
  "a run from the shell",
  { timeout: 90_000 },
  () => {
    it("shows the plan, then runs it to the end without a terminal", async () => {
      const { runs } = world(A, B);
      const plan = await planOf(runs);
      expect(plan).toMatchObject({
        base: "develop",
        blocked: null,
        drops: [],
        notes: [],
        cards: [
          { ...A, delivers: "merge", after: [] },
          { id: B.id, title: B.title, delivers: "merge", after: ["T-0001"] },
        ],
      });
      expect(existsSync(join(w.repo, ".rachetari/run.json"))).toBe(false);

      expect(await runs.start(w.repo, plan)).toEqual({ ok: true });
      await finished();
      expect((await view())?.cards.map((c) => c.step)).toEqual([
        "merged",
        "merged",
      ]);
      expect(w.git("show", "origin/develop:src/T-0002.ts")).toContain("built");
    });

    it("carries a held card on with the answer given in the shell", async () => {
      const { runs } = world(A);
      w.tell("ask-T-0001");
      await runs.start(w.repo, await planOf(runs));
      await finished();
      const question = (await view())?.cards[0]?.held?.detail ?? "";
      expect(question).toContain("Is the footer");
      // A fresh start would rebuild the card, so its plan says what goes.
      expect((await planOf(runs)).drops).toEqual(["T-0001"]);
      const unanswered = await runs.plan(w.repo, true);
      expect(unanswered).toMatchObject({ ok: false });

      await saveRunAnswer(w.repo, {
        cardId: "T-0001",
        question,
        answer: { text: "The site's.", files: [] },
      });
      const plan = await planOf(runs, true);
      expect(plan.cards).toMatchObject([{ id: "T-0001", answered: true }]);
      expect(await runs.start(w.repo, plan)).toEqual({ ok: true });
      await finished();
      expect((await view())?.cards[0]?.step).toBe("merged");
    });

    it("refuses a second run, stops the first, and carries it on", async () => {
      const { runs, processes } = world(A);
      w.tell("wait");
      const plan = await planOf(runs);
      const both = await Promise.all([
        runs.start(w.repo, plan),
        runs.start(w.repo, plan),
      ]);
      expect(both.map((r) => r.ok).sort()).toEqual([false, true]);
      await until(async () => (await view())?.cards[0]?.step === "building");
      expect(await runs.start(w.repo, plan)).toMatchObject({
        ok: false,
        reason: expect.stringContaining("still going") as string,
      });

      expect(await runs.stop(w.repo)).toEqual({ ok: true });
      const alive = (repo: string, at: string | null) =>
        processes.alive(repo, at);
      expect(await readRun(w.repo, null, alive)).toMatchObject({
        status: "stopped",
        stopReason: "its process ended before it finished",
        cards: [{ step: "stopped" }],
      });
      expect(await runs.stop(w.repo)).toMatchObject({ ok: false });

      w.tell("wait", false);
      expect(await runs.start(w.repo, await planOf(runs, true))).toEqual({
        ok: true,
      });
      await finished();
      expect((await readRun(w.repo, null, alive))?.cards[0]?.step).toBe(
        "merged",
      );
    });

    it("starts nothing when the cards changed after the plan was shown", async () => {
      const { runs } = world(A);
      const plan = await planOf(runs);
      w.writeCard({ ...B, dependsOn: [] });
      expect(await runs.start(w.repo, plan)).toMatchObject({
        ok: false,
        plan: { cards: [{ id: "T-0001" }, { id: "T-0002" }] },
      });
      expect(existsSync(join(w.repo, ".rachetari/run.json"))).toBe(false);
    });

    it("says why there is no plan", async () => {
      const { runs, processes } = world();
      expect(await runs.plan(w.repo, false)).toEqual({
        ok: false,
        reason: "no cards to run",
      });
      expect(
        await new RunStarter(null, processes).plan(w.repo, false),
      ).toMatchObject({ reason: expect.stringContaining("pnpm build") });
    });
  },
);

describe("the run's environment", () => {
  it("leaves out what the window's own launch set", () => {
    w = realRun([]);
    expect(
      runEnv({ PATH: "/bin", ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "x" }),
    ).toEqual({ PATH: "/bin" });
  });
});
