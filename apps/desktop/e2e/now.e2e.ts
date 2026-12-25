// The Now view on a repo laid out the way the kit leaves it.
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { kitFixture, type KitFixture } from "../test/kit-fixture";
import { closeApp, launchApp, runAxe, type LaunchedApp } from "./helpers";

let fx: KitFixture;
let launched: LaunchedApp;

test.beforeEach(async () => {
  fx = kitFixture();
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

const top = () =>
  launched.page.getByRole("region", { name: "The card on show" });
const column = (name: RegExp) => launched.page.getByRole("region", { name });

test("Now opens on what waits on you, and each says what to do and where", async () => {
  const { page } = launched;
  const needs = column(/^Needs you/);
  await expect(
    page.getByRole("heading", { name: "Needs you 4" }),
  ).toBeVisible();
  // The oldest is up already, without a click.
  await expect(needs.locator('[aria-current="true"]')).toHaveCount(1);

  await needs.getByRole("button", { name: /^T-0004/ }).click();
  await expect(top().getByText(/^T-0004 Dark mode, waiting/)).toBeVisible();
  await expect(
    top().getByText("Set Status to ready in CARD.md on card/T-0004."),
  ).toBeVisible();
  await expect(top().getByRole("button", { name: "Mark ready" })).toBeVisible();

  await needs.getByRole("button", { name: /^T-0005/ }).click();
  await expect(
    top().getByRole("heading", { name: "Round half up or half even?" }),
  ).toBeVisible();

  await needs.getByRole("button", { name: /^T-0009/ }).click();
  await expect(
    top().getByText(
      "Read nights/2026-11-24.md, then fix or re-plan T-0009 on card/T-0009.",
    ),
  ).toBeVisible();

  await needs.getByRole("button", { name: /can't be read/ }).click();
  await expect(
    top().getByRole("heading", { name: "This card can't be read." }),
  ).toBeVisible();
  await shot("now");
  expect(await runAxe(page)).toEqual([]);
});

test("a click on a running card brings it up, and Back returns to what waits", async () => {
  await column(/^Running/)
    .getByRole("button", { name: /^T-0003/ })
    .click();
  await expect(top()).toHaveAttribute("data-tone", "run");
  await expect(
    top().getByRole("heading", { name: "In progress on pc." }),
  ).toBeVisible();
  await expect(top().getByText("Write the CSV writer's test.")).toBeVisible();
  expect(await runAxe(launched.page)).toEqual([]);
  await top()
    .getByRole("button", { name: /^Back to/ })
    .click();
  await expect(top()).toHaveAttribute("data-tone", "need");
});

test("the health line is on Now, and History has the recent events", async () => {
  const { page } = launched;
  const health = page.getByRole("region", { name: "Health" });
  await expect(
    health.getByText("Building, 1 failing, 1 unchecked, 3 passed"),
  ).toBeVisible();
  await health.getByRole("button", { name: "See every check" }).click();
  await expect(page.getByText(/2 skills in the index/)).toBeVisible();
  await expect(page.getByText("2026-11-24: 1 merged, 1 held.")).toBeVisible();

  await page.getByRole("tab", { name: "History" }).click();
  const recent = page.getByRole("region", { name: "Recent" });
  await recent.getByRole("button", { name: /feat: the CSV button/ }).click();
  await expect(page.getByRole("tab", { name: "Cards" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a card pushed to the repo shows up without reopening it", async () => {
  const { page } = launched;
  await expect(
    page.getByRole("heading", { name: "Needs you 4" }),
  ).toBeVisible();
  // Another machine's card arrives with the next fetch; here the local branch
  // appears directly, as the watcher's next read would see it.
  const { execFileSync } = await import("node:child_process");
  execFileSync("git", ["branch", "card/T-0012", "card/T-0004"], {
    cwd: fx.repo,
  });
  // The copy is a second draft with the same id, so it shows as a second item.
  await expect(page.getByRole("heading", { name: "Needs you 5" })).toBeVisible({
    timeout: 20_000,
  });
});
