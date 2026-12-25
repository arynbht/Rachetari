// Now in the states a tidy repo hides: nothing here yet, nothing waiting, and
// long text in the smallest window, with each colour readable in both themes.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { checklistFixture } from "../test/checklist-fixture";
import { cardText, kitFixture, type KitFixture } from "../test/kit-fixture";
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
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

async function open(path: string, theme: "light" | "dark") {
  launched = await launchApp({
    repos: [{ path, name: "kit-repo" }],
    settings: { theme },
  });
  const { page } = launched;
  await page.getByRole("button", { name: /^kit-repo/ }).click();
  return {
    page,
    top: page.getByRole("region", { name: "The card on show" }),
    shot: async (name: string) => {
      const dir = process.env.SCREENSHOT_DIR;
      if (dir) await page.screenshot({ path: join(dir, `${name}.png`) });
    },
  };
}

test("a repo with no cards says how to start", async () => {
  scratch = mkdtempSync(join(tmpdir(), "rachetari-empty-"));
  git(scratch, "init", "-q", "-b", "main");
  git(scratch, "config", "user.email", "fixture@example.test");
  git(scratch, "config", "user.name", "Fixture");
  writeFileSync(join(scratch, "README.md"), "# New\n");
  git(scratch, "add", "-A");
  git(scratch, "commit", "-q", "--no-verify", "-m", "chore: start");
  const { page, top, shot } = await open(scratch, "light");
  await expect(
    top.getByRole("heading", { name: "No cards yet." }),
  ).toBeVisible();
  await expect(top).toHaveAttribute("data-tone", "next");
  await expect(page.getByText(/No checklist yet/)).toBeVisible();
  await shot("now-empty");
  expect(await runAxe(page)).toEqual([]);
});

test("with nothing waiting, Now says so", async () => {
  fx = kitFixture();
  git(fx.repo, "branch", "-q", "-D", "card/T-0004", "card/T-0006");
  git(fx.origin, "branch", "-q", "-D", "card/T-0005");
  git(fx.origin, "rm", "-q", "nights/2026-11-24.md");
  git(fx.origin, "commit", "-q", "--no-verify", "-m", "chore: no night");
  git(fx.repo, "checkout", "-q", "main");
  git(fx.repo, "pull", "-q", "--ff-only", "--prune");
  const { page, top, shot } = await open(fx.repo, "light");
  await expect(
    top.getByRole("heading", { name: "Nothing needs you." }),
  ).toBeVisible();
  await expect(top).toHaveAttribute("data-tone", "ok");
  await expect(top).toContainText(
    "One card is running. The backlog has 2 ideas.",
  );
  await expect(
    page.getByText("Questions and pull requests wait here."),
  ).toBeVisible();
  await shot("now-clear");
  expect(await runAxe(page)).toEqual([]);
});

for (const theme of ["light", "dark"] as const)
  test(`long text fits the smallest window, and each colour reads (${theme})`, async () => {
    fx = checklistFixture();
    fx.pushToOrigin(
      "T-0021",
      cardText({
        id: "T-0021",
        title: `feat: ${"a title that goes on for much longer than its row ".repeat(3).trim()}`,
        status: "blocked",
        question: `${"This explains the choice at some length, so that it runs over several lines. ".repeat(4)}Which of the two should it be? — Recommended: \`src/${"a-long-folder/".repeat(9)}file.ts\`.`,
      }),
    );
    git(fx.repo, "fetch", "-q");
    const { page, top, shot } = await open(fx.repo, theme);
    await page.setViewportSize({ width: 860, height: 560 });
    /** Brings up the first card of a column whose name matches. */
    const pick = (column: RegExp, name: RegExp) =>
      page
        .getByRole("region", { name: column })
        .getByRole("listitem")
        .getByRole("button", { name })
        .first()
        .click();

    await pick(/^Needs you/, /^T-0021/);
    await expect(
      top.getByRole("heading", { name: "Which of the two should it be?" }),
    ).toBeVisible();
    // Nothing runs off the side of the window.
    expect(
      await page.evaluate(() => {
        const main = document.querySelector("main")!;
        return main.scrollWidth - main.clientWidth;
      }),
    ).toBe(0);
    await shot(`now-long-${theme}`);
    expect(await runAxe(page), "need").toEqual([]);
    for (const [column, tone] of [
      [/^Running/, "run"],
      [/^Next/, "next"],
      [/^Merged/, "ok"],
    ] as const) {
      await pick(column, /./);
      await expect(top).toHaveAttribute("data-tone", tone);
      expect(await runAxe(page), tone).toEqual([]);
    }
  });
