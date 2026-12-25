// A runner's run on the Now and Cards tabs: the cards /plan wrote, each one's
// step as the runner's files change, and what a held card asks of the owner.
import { mkdirSync, writeFileSync } from "node:fs";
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
  const top = page.getByRole("region", { name: "The card on show" });
  const running = page.getByRole("region", { name: /^Running/ });
  await expect(
    running.getByText("Started 20 min ago, 1 delivered, $0.87"),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: /^Merged/ })
      .getByRole("button", { name: /^T-0101/ }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: /^Next/ })
      .getByRole("button", { name: /^T-0103.*After T-0102/ }),
  ).toBeVisible();

  await page
    .getByRole("region", { name: /^Needs you/ })
    .getByRole("button", { name: /^T-0104/ })
    .click();
  await expect(
    top.getByRole("heading", { name: "Round half up or half even?" }),
  ).toBeVisible();
  await expect(
    top.getByRole("button", { name: "Write an answer on T-0104" }),
  ).toBeVisible();
  await shot("fixture-now");
  expect(await runAxe(page)).toEqual([]);

  const writer = running.getByRole("button", { name: /^T-0102/ });
  await expect(writer).toContainText("Building 3 min");
  await writer.click();
  await expect(
    top.getByRole("heading", { name: "Being built." }),
  ).toBeVisible();

  // The next step shows within about two seconds of the runner writing it.
  events +=
    eventLine(ago(0), "agent-finished", "T-0102", {
      role: "builder",
      kind: "ok",
      costUsd: 0.42,
    }) + eventLine(ago(0), "agent-started", "T-0102", { role: "reviewer" });
  writeRun(fx.repo, { events });
  const wrote = Date.now();
  await expect(
    top.getByRole("heading", { name: "Being reviewed." }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(writer).toContainText("Reviewing");
  await expect(
    top.getByRole("list", { name: "What has happened" }),
  ).toContainText("Built");
  await expect(running.getByText(/\$1\.29$/)).toBeVisible();
  expect(Date.now() - wrote).toBeLessThan(4_000);

  // Half-written, it keeps what it last read; gone, the cards stay.
  writeRun(fx.repo, { run: '{"v":1,"runId":"run-1","ca' });
  await page.waitForTimeout(2_500);
  await expect(writer).toContainText("Reviewing");
  writeRun(fx.repo, { run: null, events: null });
  await expect(page.getByRole("group", { name: "The run" })).toBeHidden({
    timeout: 10_000,
  });
  await expect(page.getByRole("region", { name: /^Needs you/ })).toBeVisible();
});

test("a run that went quiet isn't shown as surely alive", async () => {
  const { page } = launched;
  writeRun(fx.repo, {
    events: eventLine(ago(90), "agent-started", "T-0102", { role: "builder" }),
  });
  await expect(
    page
      .getByRole("group", { name: "The run" })
      .getByText(/No word for 90 min, so it may have stopped or crashed/),
  ).toBeVisible();
  await page
    .getByRole("region", { name: /^Running/ })
    .getByRole("button", { name: /^T-0102/ })
    .click();
  await expect(
    page.getByText("No word for 90 min. The run may have stopped or crashed."),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Cards" }).click();
  await expect(
    page.getByRole("button", { name: /^T-0102.*Building, last heard 90 min/ }),
  ).toBeVisible();
});

test("a card's saved pictures show beside it, and open full size", async () => {
  const { page } = launched;
  const dir = join(fx.repo, ".rachetari", "shots", "T-0104");
  mkdirSync(dir, { recursive: true });
  // One white pixel.
  writeFileSync(
    join(dir, "1-new-screen.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const needs = page.getByRole("region", { name: /^Needs you/ });
  await needs.getByRole("button", { name: /^T-0004/ }).click();
  await needs.getByRole("button", { name: /^T-0104/ }).click();
  await page
    .getByRole("button", { name: "New screen, open full size" })
    .click();
  const viewer = page.getByRole("dialog", { name: "Pictures of this card" });
  await expect(viewer.getByRole("img", { name: "New screen" })).toBeVisible();
  expect(await runAxe(page)).toEqual([]);
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toBeHidden();
});

test("Tasks has each planned card once, in its column, and opens it", async () => {
  const { page } = launched;
  await page.getByRole("tab", { name: "Cards" }).click();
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
