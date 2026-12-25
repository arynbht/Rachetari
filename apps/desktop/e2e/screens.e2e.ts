// Every screen opens on the colour of its state and one sentence that says it,
// readable in both themes, and nothing runs off the side of the smallest window.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { checklistFixture } from "../test/checklist-fixture";
import type { KitFixture } from "../test/kit-fixture";
import { closeApp, launchApp, type LaunchedApp, runAxe } from "./helpers";

let fx: KitFixture | null = null;
let launched: LaunchedApp | null = null;
let scratch: string | null = null;

test.afterEach(async () => {
  if (launched) await closeApp(launched);
  fx?.remove();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  launched = fx = scratch = null;
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" });

/** The screen on show has this name, sentence and colour, and reads well. */
async function says(page: Page, name: string, tone: string, headline: RegExp) {
  await expect(
    page.getByRole("heading", { level: 2, name, exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("p:visible", { hasText: headline }).first(),
  ).toBeVisible();
  await expect(page.locator("[data-tone]").first()).toHaveAttribute(
    "data-tone",
    tone,
  );
  const over = await page.evaluate(() =>
    [document.documentElement, ...document.querySelectorAll("main, main *")]
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY))
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth)
      .map((el) => el.className),
  );
  expect(over, `${name} runs off the side`).toEqual([]);
  expect(await runAxe(page), name).toEqual([]);
}

for (const theme of ["light", "dark"] as const)
  test(`each screen opens in the colour of its state (${theme})`, async () => {
    fx = checklistFixture();
    launched = await launchApp({
      repos: [{ path: fx.repo, name: "kit-repo" }],
      settings: { theme },
    });
    const { page } = launched;
    await says(page, "All repos", "need", /^\d+ things need you\.$/);
    await page.getByRole("button", { name: /^kit-repo/ }).click();
    const tab = (name: string) => page.getByRole("tab", { name }).click();

    await tab("Cards");
    await says(page, "Cards", "need", /^\d+ cards need you\.$/);
    // An open card shrinks the top and keeps its colour.
    await page
      .locator("#panel-tasks")
      .getByRole("button", { name: /T-0003/ })
      .first()
      .click();
    await expect(
      page.locator("#panel-tasks").getByRole("button", { name: /T-0003/ }),
    ).toHaveAttribute("data-tone", "run");
    await says(page, "Cards", "need", /^\d+ cards need you\.$/);

    await tab("Health");
    await says(page, "Health", "need", /^2 checks fail and 2 are unchecked\.$/);
    await tab("History");
    await says(page, "History", "ok", /^2 cards have finished\.$/);
    await tab("Map");
    await says(page, "Map", "ok", /^The map is drawn\.$/);

    await page.setViewportSize({ width: 860, height: 560 });
    await says(page, "Map", "ok", /^The map is drawn\.$/);
    await tab("History");
    await says(page, "History", "ok", /finished\.$/);
    await tab("Health");
    await says(page, "Health", "need", /unchecked\.$/);
    await tab("Cards");
    await page.keyboard.press("Escape");
    await says(page, "Cards", "need", /need you\.$/);
  });

test("an empty repo's screens are grey and say so", async () => {
  scratch = mkdtempSync(join(tmpdir(), "rachetari-empty-"));
  git(scratch, "init", "-q", "-b", "main");
  git(scratch, "config", "user.email", "fixture@example.test");
  git(scratch, "config", "user.name", "Fixture");
  writeFileSync(join(scratch, "README.md"), "# New\n");
  git(scratch, "add", "-A");
  git(scratch, "commit", "-q", "--no-verify", "-m", "chore: start");
  launched = await launchApp({ repos: [{ path: scratch, name: "kit-repo" }] });
  const { page } = launched;
  await page.getByRole("button", { name: /^kit-repo/ }).click();
  for (const [name, headline] of [
    ["Cards", /^No cards yet\.$/],
    ["Health", /^No checklist yet\.$/],
    ["History", /^Nothing has finished yet\.$/],
    ["Map", /^No map yet\.$/],
  ] as const) {
    await page.getByRole("tab", { name }).click();
    await says(page, name, "next", headline);
  }
});
