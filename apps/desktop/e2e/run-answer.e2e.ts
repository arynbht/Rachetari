// Answering a builder's question from the top of Now: "Yes" only fills the form
// in, saving writes the run's questions.md, and the card stays up with its answer.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { kitFixture, type KitFixture } from "../test/kit-fixture";
import {
  eventLine,
  planCards,
  runJson,
  type RunCardSpec,
  writeRun,
} from "../test/run-fixture";
import { closeApp, launchApp, runAxe, type LaunchedApp } from "./helpers";

const CARD: RunCardSpec = { id: "T-0104", title: "fix: rounding in totals" };
const asked = (detail: string): RunCardSpec => ({
  ...CARD,
  state: "done",
  outcome: { kind: "held", reason: "builder-question", detail },
});
const ASK =
  "The old check opens three totals together, so it can't pass. Can I update the check to match the new screen? It's one more file, `e2e/totals.mjs`.";

let fx: KitFixture;
let launched: LaunchedApp;

test.beforeEach(async () => {
  fx = kitFixture();
  planCards(fx, [CARD]);
  writeRun(fx.repo, {
    run: runJson([asked(ASK)]),
    events: eventLine(new Date().toISOString(), "held", CARD.id, {
      reason: "builder-question",
    }),
  });
  launched = await launchApp({ repos: [{ path: fx.repo, name: "kit-repo" }] });
  await launched.page.getByRole("button", { name: /^kit-repo/ }).click();
  await launched.page
    .getByRole("region", { name: /^Needs you/ })
    .getByRole("button", { name: /^T-0104/ })
    .click();
});

test.afterEach(async () => {
  await closeApp(launched);
  fx.remove();
});

const top = () =>
  launched.page.getByRole("region", { name: "The card on show" });
const file = () => join(fx.repo, ".rachetari", "questions.md");
const row = (column: RegExp) =>
  launched.page
    .getByRole("region", { name: column })
    .getByRole("button", { name: /^T-0104/ });
const shot = async (name: string) => {
  const dir = process.env.SCREENSHOT_DIR;
  if (dir) await launched.page.screenshot({ path: join(dir, `${name}.png`) });
};

test("Yes fills the answer and the file in, and saving keeps the card up", async () => {
  const { page } = launched;
  await expect(
    top().getByRole("heading", {
      name: "Can I update the check to match the new screen?",
    }),
  ).toBeVisible();
  await top().getByRole("button", { name: "Yes on T-0104" }).click();
  const answer = top().getByLabel("Your answer on T-0104");
  await expect(answer).toBeFocused();
  await expect(answer).toHaveValue("Yes.");
  await expect(top().getByLabel("More files it may change")).toHaveValue(
    "e2e/totals.mjs",
  );
  expect(existsSync(file())).toBe(false);
  await shot("answer-form");
  expect(await runAxe(page)).toEqual([]);

  await top().getByRole("button", { name: "Save answer" }).click();
  await expect(top().getByText("Your answer: Yes.")).toBeVisible();
  await expect(top()).toContainText("It may also change: e2e/totals.mjs");
  await expect(top()).toContainText("The run is still going.");
  await expect(row(/^Next/)).toContainText("Answered");
  await expect(row(/^Needs you/)).toHaveCount(0);
  expect(readFileSync(file(), "utf8")).toContain(
    "Answer: Yes.\nAllow files: e2e/totals.mjs\n",
  );
  expect(await runAxe(page)).toEqual([]);

  // The run ends: now it waits to be resumed.
  writeRun(fx.repo, { run: runJson([asked(ASK)], { status: "complete" }) });
  await expect(row(/^Needs you/)).toContainText("Resume");
  await expect(top()).toHaveAttribute("data-tone", "need");
  await expect(top()).toContainText("rachetari run --resume --go");
  await shot("answer-saved");
  expect(await runAxe(page)).toEqual([]);

  // Still open to a change.
  await top().getByRole("button", { name: "Change the answer" }).click();
  await expect(answer).toHaveValue("Yes.");
  await answer.fill("No, leave it.");
  await top().getByLabel("More files it may change").fill("");
  await top().getByRole("button", { name: "Save answer" }).click();
  await expect(top().getByText("Your answer: No, leave it.")).toBeVisible();
  expect(readFileSync(file(), "utf8")).not.toContain("Allow files: e2e");
});

test("a typed answer survives another card, and a refusal keeps it", async () => {
  await top()
    .getByRole("button", { name: "Write an answer on T-0104" })
    .click();
  const answer = top().getByLabel("Your answer on T-0104");
  await answer.fill("Only the first total.");
  await top().getByRole("button", { name: "Add e2e/totals.mjs" }).click();
  await launched.page
    .getByRole("region", { name: /^Needs you/ })
    .getByRole("button", { name: /^T-0004/ })
    .click();
  await row(/^Needs you/).click();
  await expect(answer).toHaveValue("Only the first total.");

  await top().getByLabel("More files it may change").fill("../other/a.ts");
  await top().getByRole("button", { name: "Save answer" }).click();
  await expect(top().getByRole("alert")).toHaveText(
    'Not saved: "../other/a.ts" is outside the repo.',
  );
  await expect(answer).toHaveValue("Only the first total.");
  expect(existsSync(file())).toBe(false);
  expect(await runAxe(launched.page)).toEqual([]);

  await top().getByRole("button", { name: "Cancel" }).click();
  await expect(
    top().getByRole("button", { name: "Write an answer on T-0104" }),
  ).toBeFocused();
});
