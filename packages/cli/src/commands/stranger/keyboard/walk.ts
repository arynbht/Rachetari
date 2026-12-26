import { setTimeout as wait } from "node:timers/promises";

import type { Page } from "./page.js";

export interface Control {
  id: number;
  label: string;
  /** `native` works by keyboard on its own; `custom` only if the page made it. */
  kind: "native" | "field" | "custom";
  /** Controls that share one Tab stop, such as a set of tabs; empty for none. */
  group: string;
  named: boolean;
  canFocus: boolean;
}

interface Focused extends Control {
  frame: boolean;
  looksDifferent: boolean;
}

export interface Walk {
  controls: Control[];
  unreachable: Control[];
  unseen: Control[];
  nameless: Control[];
  dead: Control[];
  /** Where Tab got stuck, with something still ahead. */
  trap?: Control | undefined;
  /** An embedded page from elsewhere swallowed the focus: what follows was not walked. */
  frame: boolean;
}

const MOST_TABS = 300;
const MOST_TRIED = 40;
const STUCK_AFTER = 3;

const ask = <T>(page: Page, call: string): Promise<T> =>
  page.run<T>(`window.__stranger.${call}`);

interface Tabbed {
  stops: Map<number, Focused>;
  last: Focused | undefined;
  /** Whether Tab came to the end of the page, rather than going round inside it. */
  leftPage: boolean;
}

/** Presses Tab until it has been round the page once, or gets nowhere. */
async function tabThrough(page: Page): Promise<Tabbed> {
  const stops = new Map<number, Focused>();
  let last: Focused | undefined;
  let leftPage = false;
  let stuck = 0;
  for (let i = 0; i < MOST_TABS; i++) {
    await page.press("Tab");
    const now = await ask<Focused | null>(page, "focus()");
    if (!now) {
      if (leftPage) break;
      leftPage = true;
      last = undefined;
      continue;
    }
    if (now.id === last?.id) {
      stuck += 1;
      if (stuck === STUCK_AFTER) break;
      continue;
    }
    stuck = 0;
    last = now;
    if (stops.has(now.id)) break;
    stops.set(now.id, now);
  }
  return { stops, last, leftPage };
}

/** Compares two pictures, for a focus style the list of styles doesn't cover. */
async function looksSame(page: Page, id: number): Promise<boolean> {
  if (!(await ask<boolean>(page, `isThere(${id})`))) return false;
  if (!(await ask<boolean>(page, `focusOn(${id})`))) return false;
  const box = await ask<Parameters<Page["picture"]>[0]>(page, `boxOf(${id})`);
  await wait(200);
  const withFocus = await page.picture(box);
  await ask(page, "blur()");
  await wait(200);
  return withFocus === (await page.picture(box));
}

interface Signs {
  clicked: number;
  changes: number;
  at: string;
  focus: number;
}

/** Whether Enter or Space does what a click would. The page is locked: nothing is sent. */
async function answersKeys(page: Page, control: Control): Promise<boolean> {
  const native = control.kind === "native";
  await ask(page, `holdClicks(${native})`);
  for (const key of ["Enter", "Space"]) {
    if (!(await ask<boolean>(page, `focusOn(${control.id})`))) return true;
    const before = await ask<Signs>(page, "signs()");
    const stopped = page.stopped();
    await page.press(key);
    await wait(native ? 0 : 100);
    const after = await ask<Signs>(page, "signs()");
    const moved =
      after.changes !== before.changes ||
      after.at !== before.at ||
      after.focus !== before.focus ||
      page.stopped() !== stopped;
    if (after.clicked !== before.clicked || (!native && moved)) return true;
  }
  return !native && (await ask<boolean>(page, `hearsKeys(${control.id})`));
}

async function deadControls(
  page: Page,
  controls: readonly Control[],
): Promise<Control[]> {
  const dead: Control[] = [];
  // The page's own controls last: pressing one for real can change the page.
  const order = [
    ...controls.filter((c) => c.kind === "native"),
    ...controls.filter((c) => c.kind === "custom"),
  ].slice(0, MOST_TRIED);
  for (const control of order)
    if (
      (await ask<boolean>(page, `isThere(${control.id})`)) &&
      !(await answersKeys(page, control))
    )
      dead.push(control);
  return dead;
}

/** Walks the open page with Tab, then tries Enter and Space on what it found. */
export async function walkPage(page: Page): Promise<Walk> {
  page.lock();
  await ask(page, "rememberLooks()");
  const controls = await ask<Control[]>(page, "controls()");
  const { stops, last, leftPage } = await tabThrough(page);

  const frame = !!last?.frame;
  const groups = new Set([...stops.values()].map((s) => s.group));
  const missed: Control[] = [];
  for (const c of controls)
    if (
      !stops.has(c.id) &&
      !(c.group && groups.has(c.group)) &&
      (await ask<boolean>(page, `isThere(${c.id})`))
    )
      missed.push(c);
  const ahead = missed.some((c) => c.canFocus);
  const trap = !leftPage && !frame && ahead ? last : undefined;

  const unseen: Control[] = [];
  for (const stop of [...stops.values()].slice(0, MOST_TRIED))
    if (!stop.frame && !stop.looksDifferent && (await looksSame(page, stop.id)))
      unseen.push(stop);

  const reached = controls.filter((c) => !missed.includes(c));
  return {
    controls,
    unreachable: trap || frame ? missed.filter((c) => !c.canFocus) : missed,
    unseen,
    nameless: controls.filter((c) => !c.named),
    dead: await deadControls(page, reached),
    trap,
    frame,
  };
}
