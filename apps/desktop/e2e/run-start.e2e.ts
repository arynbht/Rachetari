// A run from the window alone: the plan, the second click, a builder's question,
// its answer, and the run carried on to the end. The run is Rachetari's own command
// on a real repo; only `claude` is a stand-in, so nothing is spent.
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { CLI, realRun, type RealRun } from "../test/real-run-fixture";
import { closeApp, launchApp, type LaunchedApp, runAxe } from "./helpers";

test.skip(process.platform === "win32", "the stand-in is a shebang script");

let w: RealRun | null = null;
let launched: LaunchedApp | null = null;

test.afterEach(async () => {
  if (launched) await closeApp(launched);
  w?.remove();
  launched = w = null;
});

async function open(theme: "light" | "dark"): Promise<Page> {
  launched = await launchApp({
    repos: [{ path: w!.repo, name: "demo-app" }],
    settings: { theme },
    env: { ...w!.env, RACHETARI_CLI: JSON.stringify(["node", CLI]) },
  });
  const { page } = launched;
  await page.getByRole("button", { name: /^demo-app/ }).click();
  return page;
}
const shot = async (page: Page, name: string) => {
  const dir = process.env.SCREENSHOT_DIR;
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`) });
};
const headline = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "The card on show" })
    .getByRole("heading", { name });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

for (const theme of ["light", "dark"] as const)
  test(`a run is started, answered and carried on without a terminal (${theme})`, async () => {
    test.setTimeout(120_000);
    w = realRun([
      { id: "T-0001", title: "feat: the export button" },
      {
        id: "T-0002",
        title: "feat: the CSV writer",
        dependsOn: ["T-0001"],
      },
      { id: "T-0003", title: "feat: the sign-in page", risk: "needs-you" },
    ]);
    w.tell("ask-T-0001");
    w.tell("wait");
    const page = await open(theme);
    await expect(headline(page, "Nothing needs you.")).toBeVisible();

    await button(page, "Start a run").click();
    await expect(headline(page, "Start 3 cards?")).toBeVisible();
    await expect(
      page.getByText(/The plan. Nothing has started./),
    ).toBeVisible();
    const list = page.getByRole("list", { name: "Cards in this run" });
    await expect(list.getByRole("listitem")).toHaveCount(3);
    await expect(list).toContainText("after T-0001");
    await shot(page, `start-plan-${theme}`);
    expect(await runAxe(page), "plan").toEqual([]);

    // Cancel starts nothing and gives the page back.
    await button(page, "Cancel").click();
    await expect(headline(page, "Nothing needs you.")).toBeFocused();
    expect(w.git("status", "--porcelain")).toBe("");

    await button(page, "Start a run").click();
    await button(page, "Start the run").click();
    await expect(page.getByRole("group", { name: "The run" })).toContainText(
      "Started",
    );
    await expect(
      page.getByRole("region", { name: /^Running/ }).getByRole("listitem"),
    ).toHaveCount(1);
    await expect(button(page, "Start a run")).toHaveCount(0);
    await shot(page, `start-running-${theme}`);
    expect(await runAxe(page), "running").toEqual([]);

    w.tell("wait", false);
    await expect(
      headline(page, "Is the footer the site's or the page's?"),
    ).toBeVisible({ timeout: 30_000 });
    await button(page, "Write an answer on T-0001").click();
    await page.getByLabel(/^Your answer/).fill("The site's.");
    await button(page, "Save answer").click();
    await expect(
      page.getByRole("group", { name: "The run" }),
    ).not.toContainText("Started", { timeout: 30_000 });
    await shot(page, `start-answered-${theme}`);
    // The card for the owner came back as a pull request.
    await expect(
      page.getByRole("region", { name: /^Needs you/ }).getByRole("button", {
        name: /T-0003 .*Merge/,
      }),
    ).toBeVisible();
    await button(page, "Resume the run").first().click();
    await expect(headline(page, "Carry on with 2 cards?")).toBeVisible();
    await expect(list).toContainText("carries on with your answer");
    await shot(page, `start-resume-${theme}`);
    await button(page, "Start the run").click();
    await expect(
      page
        .getByRole("region", { name: /^Merged/ })
        .getByRole("button", { name: /T-0002/ }),
    ).toBeVisible({ timeout: 60_000 });
    expect(w.git("show", "origin/develop:src/T-0001.ts")).toContain("built");
  });

test("a run is stopped from the window, and says so at once", async () => {
  w = realRun([{ id: "T-0001", title: "feat: the export button" }]);
  w.tell("wait");
  const page = await open("light");
  await button(page, "Start a run").click();
  await expect(headline(page, "Start 1 card?")).toBeVisible();
  await button(page, "Start the run").click();
  await button(page, "Stop the run").click();
  await shot(page, "stop-ask");
  expect(await runAxe(page)).toEqual([]);
  await button(page, "Stop it").click();
  await expect(headline(page, "The run ended with 1 card left.")).toBeVisible();
  await expect(button(page, "Resume the run")).toHaveCount(1);
  await shot(page, "stop-stopped");
});

test("cards that changed since the plan start nothing", async () => {
  w = realRun([{ id: "T-0001", title: "feat: the export button" }]);
  const page = await open("light");
  await button(page, "Start a run").click();
  await expect(headline(page, "Start 1 card?")).toBeVisible();
  w.writeCard({ id: "T-0002", title: "feat: the CSV writer" });
  await button(page, "Start the run").click();
  await expect(page.getByRole("alert")).toContainText(
    "Not started: the cards have changed",
  );
  await expect(headline(page, "Start 2 cards?")).toBeVisible();
  await shot(page, "start-changed");
});
