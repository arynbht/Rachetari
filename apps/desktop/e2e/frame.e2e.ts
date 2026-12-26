// The shell frame: the window, the header, the tab bar and the theme.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { expect, test } from "@playwright/test";

import {
  APP_MAIN,
  closeApp,
  launchApp,
  runAxe,
  type LaunchedApp,
} from "./helpers";

const TABS = ["Now", "Cards", "Health", "History", "Map"];

let repo: string;
let launched: LaunchedApp;

test.beforeEach(async () => {
  repo = mkdtempSync(join(tmpdir(), "rachetari-frame-"));
  launched = await launchApp({ repos: [{ path: repo, name: "frame-repo" }] });
});

test.afterEach(async () => {
  await closeApp(launched);
  rmSync(repo, { recursive: true, force: true });
});

/** Save a screenshot for the PR when SCREENSHOT_DIR is set. */
async function shot(name: string): Promise<void> {
  const dir = process.env.SCREENSHOT_DIR;
  if (dir) await launched.page.screenshot({ path: join(dir, `${name}.png`) });
}

test("the list of repos opens first", async () => {
  const { page } = launched;
  await expect(page.getByRole("heading", { name: "All repos" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await shot("frame-home");
});

test("a repo opens on Now with the five tabs in order", async () => {
  const { page } = launched;
  await page.getByRole("button", { name: /^frame-repo/ }).click();
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveText(TABS);
  await expect(page.getByRole("tab", { name: "Now" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByRole("heading", { name: "Now" })).toBeVisible();
  await shot("frame-repo-now");
  expect(await runAxe(page)).toEqual([]);
});

test("the tab bar moves with the arrow keys, Home and End, and wraps", async () => {
  const { page } = launched;
  await page.getByRole("button", { name: /^frame-repo/ }).click();
  await page.getByRole("tab", { name: "Now" }).focus();
  const selected = page.locator('[role="tab"][aria-selected="true"]');

  await page.keyboard.press("ArrowRight");
  await expect(selected).toHaveText("Cards");
  await expect(page.getByRole("heading", { name: "Cards" })).toBeVisible();
  await page.keyboard.press("End");
  await expect(selected).toHaveText("Map");
  await page.keyboard.press("ArrowRight");
  await expect(selected).toHaveText("Now");
  await page.keyboard.press("ArrowLeft");
  await expect(selected).toHaveText("Map");
  await page.keyboard.press("Home");
  await expect(selected).toHaveText("Now");
});

test("the theme button cycles dark, light and system, and the theme applies", async () => {
  const { page } = launched;
  await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
  const theme = page.getByRole("button", { name: /^Theme: / });
  await expect(theme).toHaveText("Theme: Dark");
  await expect(page.locator("html")).toHaveClass(/dark/);

  await theme.click();
  await expect(theme).toHaveText("Theme: Light");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await shot("frame-theme-light");
  await theme.click();
  await expect(theme).toHaveText("Theme: System");
  await theme.click();
  await expect(theme).toHaveText("Theme: Dark");
  await expect(page.locator("html")).toHaveClass(/dark/);
  expect(await runAxe(page)).toEqual([]);
});

test("a second shell shows the first one and closes", async () => {
  const { app, userDataDir } = launched;
  const electron = await app.evaluate(() => process.execPath);
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.minimize(),
  );
  const { stderr } = await promisify(execFile)(
    electron,
    [APP_MAIN, `--user-data-dir=${userDataDir}`, "--no-sandbox"],
    { env: { ...process.env, RACHETARI_E2E: "1" }, timeout: 20_000 },
  );
  expect(stderr).toContain("the shell is already open");
  const windows = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => w.isMinimized()),
  );
  expect(windows).toEqual([false]);
});
