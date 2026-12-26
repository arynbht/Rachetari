import { setTimeout as wait } from "node:timers/promises";

import type { PathStep } from "../config.js";
import { CantTry } from "../outcome.js";
import type { Page } from "./page.js";

const MOST_TABS = 150;
const SEE_MS = 10_000;

const js = JSON.stringify;

/** Tabs until the control called `name` has the focus. */
async function tabTo(page: Page, name: string): Promise<boolean> {
  for (let i = 0; i < MOST_TABS; i++) {
    await page.press("Tab");
    const at = await page.run<string | null>("window.__stranger.focusedName()");
    if (at?.toLowerCase().includes(name.toLowerCase())) return true;
  }
  return false;
}

async function sees(page: Page, words: string): Promise<boolean> {
  const until = Date.now() + SEE_MS;
  for (;;) {
    // Between two pages there is nothing to ask yet.
    const there = await page
      .run<boolean>(`document.body.innerText.includes(${js(words)})`)
      .catch(() => false);
    if (there || Date.now() > until) return there;
    await wait(200);
  }
}

/** Does one step; the words say what a person without a mouse could not do. */
async function doStep(
  page: Page,
  step: PathStep,
  base: URL,
): Promise<string | undefined> {
  if (step.open) await page.goto(new URL(step.open, base));
  if (step.to && !(await tabTo(page, step.to)))
    return `Tab never reached "${step.to}"`;
  if (step.type) await page.type(step.type);
  if (step.press) await page.press(step.press);
  if (step.see && !(await sees(page, step.see)))
    return `"${step.see}" never showed up`;
  return undefined;
}

export async function followSteps(
  page: Page,
  steps: readonly PathStep[],
  base: URL,
): Promise<string | undefined> {
  for (const [i, step] of steps.entries()) {
    const problem = await doStep(page, step, base);
    if (problem) return `Step ${i + 1}: ${problem}`;
  }
  return undefined;
}

/** Puts the focus on a control by its name, without the keyboard: for signing in. */
export async function focusNamed(page: Page, name: string): Promise<void> {
  if (!(await page.run<boolean>(`window.__stranger.focusNamed(${js(name)})`)))
    throw new CantTry(
      `the sign-in page has nothing called "${name}". Use the name a person sees on it.`,
    );
}
