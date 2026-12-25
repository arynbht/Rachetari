// A runner's run on the Now and Tasks tabs: the cards /plan wrote, each one's
// step as the runner's files change, and what a held card asks of the owner.
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { kitFixture, type KitFixture } from "../test/kit-fixture";
import {
  buildCard,
  eventLine,
  mergeCard,
  planCards,
  runJson,
  type RunCardSpec,
  writeRun,
} from "../test/run-fixture";
import { closeApp, launchApp, runAxe, type LaunchedApp } from "./helpers";

const CARDS: RunCardSpec[] = [
  { id: "T-0101", title: "feat: the export button" },
  { id: "T-0102", title: "feat: the CSV writer", dependsOn: ["T-0101"] },
  { id: "T-0103", title: "feat: quoted commas", dependsOn: ["T-0102"] },
  { id: "T-0104", title: "fix: rounding in totals" },
];
const [FIRST, WRITER, COMMAS, ROUNDING] = CARDS as [
  RunCardSpec,
  RunCardSpec,
  RunCardSpec,
  RunCardSpec,
];
const MERGED = {
  ...FIRST,
  state: "done" as const,
  outcome: { kind: "merged", sha: "abc1234" },
  costUsd: 0.56,
};
const ASKED = {
  ...ROUNDING,
  state: "done" as const,
  outcome: {
    kind: "held",
    reason: "builder-question",
    detail: "Round half up or half even?",
  },
  costUsd: 0.31,
};
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

let fx: KitFixture;
let launched: LaunchedApp;
let events: string;

test.beforeEach(async () => {
  fx = kitFixture();
  planCards(fx, CARDS);
  buildCard(fx, FIRST);
  mergeCard(fx, FIRST.id);
  buildCard(fx, WRITER);
  events =
    eventLine(ago(9), "merged", "T-0101", { sha: "abc1234" }) +
    eventLine(ago(5), "held", "T-0104", { reason: "builder-question" }) +
    eventLine(ago(3), "agent-started", "T-0102", { role: "builder" });
  writeRun(fx.repo, {
    run: runJson(
      [MERGED, { ...WRITER, state: "running", step: "run" }, COMMAS, ASKED],
      { startedAt: Date.now() - 20 * 60_000 },
    ),
    events,
  });
  launched = await launchApp({ repos: [{ path: fx.repo, name: "kit-repo" }] });
  await launched.page.getByRole("button", { name: /^kit-repo/ }).click();
});

test.afterEach(async () => {
  await closeApp(launched);
  fx.remove();
});

async function shot(name: string): Promise<void> {
  const dir = process.env.SCREENSHOT_DIR;
  if (dir)
    await launched.page.screenshot({
      path: join(dir, `${name}.png`),
      fullPage: true,
    });
}

test("Now follows the run, and says what a held card needs", async () => {
  const { page } = launched;
  const run = page.getByRole("region", { name: "Run", exact: true });
  await expect(
    run.getByText(/Running as of its last event, 3 min/),
  ).toBeVisible();
  await expect(
    run.getByRole("button", { name: /T-0101.*Merged/ }),
  ).toBeVisible();
  const writer = run.getByRole("button", { name: /^T-0102/ });
  await expect(writer).toContainText("Building");
  await expect(run.getByRole("button", { name: /^T-0103/ })).toContainText(
    "Waiting for T-0102",
  );

  const needs = page.getByRole("region", { name: /Needs you/ });
  await expect(
    needs.getByText("Round half up or half even?").first(),
  ).toBeVisible();
  await expect(needs.getByText(/\.rachetari\/questions\.md/)).toBeVisible();
  await shot("fixture-now");
  expect(await runAxe(page)).toEqual([]);

  // The next step shows within about two seconds of the runner writing it.
  events +=
    eventLine(ago(0), "agent-finished", "T-0102", {
      role: "builder",
      kind: "ok",
      costUsd: 0.42,
    }) + eventLine(ago(0), "agent-started", "T-0102", { role: "reviewer" });
  writeRun(fx.repo, { events });
  const wrote = Date.now();
  await expect(writer).toContainText("In review", { timeout: 10_000 });
  await expect(writer).toContainText("$0.42");
  expect(Date.now() - wrote).toBeLessThan(4_000);

  // Half-written, it keeps what it last read; gone, the cards stay.
  writeRun(fx.repo, { run: '{"v":1,"runId":"run-1","ca' });
  await page.waitForTimeout(2_500);
  await expect(writer).toContainText("In review");
  writeRun(fx.repo, { run: null, events: null });
  await expect(run).toBeHidden({ timeout: 10_000 });
  await expect(needs).toBeVisible();
});

test("a run that went quiet isn't shown as surely alive", async () => {
  const { page } = launched;
  writeRun(fx.repo, {
    events: eventLine(ago(90), "agent-started", "T-0102", { role: "builder" }),
  });
  const run = page.getByRole("region", { name: "Run", exact: true });
  await expect(run.getByText(/last event, 90 min ago/)).toBeVisible();
  await expect(run.getByText(/may have stopped or crashed/)).toBeVisible();
  await page.getByRole("tab", { name: "Tasks" }).click();
  await expect(
    page.getByRole("button", { name: /^T-0102.*Building, last heard 90 min/ }),
  ).toBeVisible();
});

test("Tasks has each planned card once, in its column, and opens it", async () => {
  const { page } = launched;
  await page.getByRole("tab", { name: "Tasks" }).click();
  const board = page.getByRole("region", { name: "Board", exact: true });
  await expect(
    board
      .getByRole("region", { name: /^In progress/ })
      .getByRole("button", { name: /T-0102.*Building/ }),
  ).toBeVisible();
  await expect(
    board
      .getByRole("region", { name: /^Ready/ })
      .getByRole("button", { name: /T-0103.*After T-0102/ }),
  ).toBeVisible();
  await expect(
    board
      .getByRole("region", { name: /^Blocked/ })
      .getByRole("button", { name: /T-0104.*Builder's question/ }),
  ).toBeVisible();
  await expect(
    board
      .getByRole("region", { name: /^Done/ })
      .getByRole("button", { name: /^T-0101/ }),
  ).toBeVisible();
  await expect(page.getByText("No CARD.md yet")).toHaveCount(0);
  await shot("fixture-tasks");
  expect(await runAxe(page)).toEqual([]);

  await board.getByRole("button", { name: /^T-0102/ }).click();
  const record = page.getByRole("region", { name: "T-0102 record" });
  await expect(record.getByText("The day doc asks for it.")).toBeVisible();
  await expect(record.getByText("After T-0101 (done)")).toBeVisible();
  await expect(record.getByText(/last: builder started/)).toBeVisible();
  await shot("fixture-record");
});
