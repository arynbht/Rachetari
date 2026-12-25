// The questions on Now: a card's come up one at a time at the top, and
// "Copy all", which puts them on the clipboard in open-questions.md's format.
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { cardText, kitFixture, type KitFixture } from "../test/kit-fixture";
import { closeApp, launchApp, runAxe, type LaunchedApp } from "./helpers";

let fx: KitFixture;
let launched: LaunchedApp;

const QUESTIONS = [
  "- [ ] Which file holds the answers? — Recommended: `src/answers.ts`. Options: `src/panel.ts`; a new package.",
  "- [x] Already answered? — Recommended: yes.",
  "- [ ] Commit, or commit and push? — Recommended: commit only.",
];

test.beforeEach(async () => {
  fx = kitFixture();
  // Another machine's card with two open questions; a fetch brings it in.
  fx.pushToOrigin(
    "T-0014",
    cardText({
      id: "T-0014",
      title: "feat: answer from the panel",
      status: "in progress",
      heldBy: "laptop",
      question: "PLACEHOLDER",
    }).replace("- [ ] PLACEHOLDER", QUESTIONS.join("\n")),
  );
  execFileSync("git", ["fetch", "-q"], { cwd: fx.repo });
  launched = await launchApp({ repos: [{ path: fx.repo, name: "kit-repo" }] });
  await launched.page.getByRole("button", { name: /^kit-repo/ }).click();
});

test.afterEach(async () => {
  await closeApp(launched);
  fx.remove();
});

test("a card's questions come up one at a time, each with its recommendation", async () => {
  const { page } = launched;
  const top = page.getByRole("region", { name: "The card on show" });
  const needs = page.getByRole("region", { name: /^Needs you/ });

  await needs.getByRole("button", { name: /^T-0005/ }).click();
  await expect(
    top.getByRole("heading", { name: "Round half up or half even?" }),
  ).toBeVisible();
  await expect(
    top.getByText("The card doesn't recommend an answer."),
  ).toBeVisible();

  await needs.getByRole("button", { name: /^T-0014/ }).click();
  await expect(
    top.getByText(/^T-0014 Answer from the panel.*question 1 of 2$/),
  ).toBeVisible();
  await expect(
    top.getByRole("heading", { name: "Which file holds the answers?" }),
  ).toBeVisible();
  await expect(top).toContainText("Recommended: src/answers.ts");
  await expect(top).toContainText("Other options: src/panel.ts; a new package");

  await top.getByRole("button", { name: "Next question" }).click();
  await expect(
    top.getByRole("heading", { name: "Commit, or commit and push?" }),
  ).toBeVisible();
  await expect(top).toContainText("Recommended: commit only");
  await expect(page.getByText("Already answered?")).toHaveCount(0);

  // Needs you still has one row per card.
  await expect(
    page.getByRole("heading", { name: "Needs you 5" }),
  ).toBeVisible();

  const dir = process.env.SCREENSHOT_DIR;
  if (dir) await page.screenshot({ path: join(dir, "questions.png") });
  expect(await runAxe(page)).toEqual([]);
});

test("Copy all puts every open question on the clipboard in open-questions.md's format", async () => {
  const { app, page } = launched;
  await app.evaluate(({ clipboard }) => clipboard.writeText(""));
  const panel = page.getByRole("region", { name: /^Needs you/ });
  await panel.getByRole("button", { name: "Copy all questions" }).click();
  await expect(panel.getByRole("status")).toHaveText("Copied");

  const expected = [
    "## T-0005 · fix: the export rounds wrong",
    "",
    "1. Round half up or half even?",
    "",
    "Answer:",
    "",
    "## T-0014 · feat: answer from the panel",
    "",
    "1. Which file holds the answers? — Recommended: `src/answers.ts`. Other options: `src/panel.ts`; a new package.",
    "2. Commit, or commit and push? — Recommended: commit only.",
    "",
    "Answer:",
    "",
  ].join("\n");
  // Chromium writes Windows' clipboard with CRLF line ends; the text is the same.
  await expect
    .poll(async () =>
      (await app.evaluate(({ clipboard }) => clipboard.readText())).replace(
        /\r\n/g,
        "\n",
      ),
    )
    .toBe(expected);
});
