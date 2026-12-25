// The shell's own status on the display branch's line, in Now, Tasks and
// Checklist: the repo's background fetch ("fetched N s ago", or why it
// failed).
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { cardText, kitFixture, type KitFixture } from "../test/kit-fixture";
import { closeApp, launchApp, runAxe, type LaunchedApp } from "./helpers";

let fx: KitFixture;
let launched: LaunchedApp | null = null;

test.beforeEach(() => {
  fx = kitFixture();
});

test.afterEach(async () => {
  if (launched) await closeApp(launched);
  launched = null;
  fx.remove();
});

async function open(env: Record<string, string> = {}): Promise<Page> {
  launched = await launchApp({
    repos: [{ path: fx.repo, name: "kit-repo" }],
    env,
  });
  await launched.page.getByRole("button", { name: /^kit-repo/ }).click();
  return launched.page;
}

/** A view's panel: the others stay mounted, hidden. */
const panel = (page: Page, tab: string) =>
  page.getByRole("tabpanel", { name: tab });

async function showTab(page: Page, tab: string): Promise<void> {
  await page.getByRole("tab", { name: tab }).click();
  await expect(
    page.getByRole("heading", { level: 2, name: tab }),
  ).toBeVisible();
}

const FETCHED = /^fetched \d+ (s|min) ago$/;

/** Now's header, from the window's top down to `height`. */
async function headerShot(
  page: Page,
  name: string,
  height = 280,
): Promise<void> {
  const dir = process.env.SCREENSHOT_DIR;
  if (!dir) return;
  await showTab(page, "Now");
  const width = await page.evaluate(() => window.innerWidth);
  await page.screenshot({
    path: join(dir, name),
    clip: { x: 0, y: 0, width, height },
  });
}

test("shows fetched N s ago, and it ticks", async () => {
  const page = await open();
  for (const tab of ["Now", "Cards", "Health"]) {
    await showTab(page, tab);
    const fetched = panel(page, tab).getByText(FETCHED);
    await expect(fetched).toBeVisible();
    const first = await fetched.textContent();
    await expect(fetched).not.toHaveText(first ?? "", { timeout: 5000 });
    await expect(
      panel(page, tab).getByText("showing main", { exact: true }),
    ).toBeVisible();
    expect(await runAxe(page)).toEqual([]);
  }
});

test("a failing fetch shows in the header", async () => {
  const missing = join(fx.repo, "..", "no-such-remote");
  execFileSync("git", ["remote", "add", "gone", missing], { cwd: fx.repo });
  const page = await open();

  for (const tab of ["Now", "Cards", "Health"]) {
    await showTab(page, tab);
    await expect(
      panel(page, tab).getByText(/^fetch failed: .*no-such-remote/),
    ).toBeVisible();
    expect(await runAxe(page)).toEqual([]);
  }
  // The repo's own error box stays the only alert.
  await expect(page.getByRole("alert")).toHaveCount(1);
  await expect(page.getByRole("alert")).toContainText("Couldn't fetch");
  // Taller: the repo's error box sits above the tabs.
  await headerShot(page, "fetch-failed.png", 430);
});

test("a card pushed to the origin shows after the next background fetch, without reopening the repo", async () => {
  const page = await open({ RACHETARI_FETCH_INTERVAL_MS: "1000" });
  await expect(
    page.getByRole("heading", { name: "Needs you 4" }),
  ).toBeVisible();
  await expect(panel(page, "Now").getByText(FETCHED)).toBeVisible();

  fx.pushToOrigin(
    "T-0012",
    cardText({
      id: "T-0012",
      title: "feat: from the laptop",
      status: "draft",
      gate: "needs you",
    }),
  );
  await expect(page.getByRole("heading", { name: "Needs you 5" })).toBeVisible({
    timeout: 20_000,
  });
  expect(await runAxe(page)).toEqual([]);
});
