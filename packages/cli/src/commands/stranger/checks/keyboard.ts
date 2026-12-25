import { fillIn, isPageSignIn, type KeyboardPage } from "../config.js";
import { samePlace } from "../answers.js";
import { type Context, forEachIn } from "../context.js";
import { mayWrite } from "../hosts.js";
import { type AxeProblem, findAxe, runAxe } from "../keyboard/axe.js";
import type { Page } from "../keyboard/page.js";
import { followSteps } from "../keyboard/steps.js";
import { type Control, type Walk, walkPage } from "../keyboard/walk.js";
import {
  attempt,
  brokeIn,
  CantTry,
  held,
  notTried,
  type Outcome,
  unproven,
} from "../outcome.js";
import type { Check } from "./check.js";

const NAMED = 6;

const named = (controls: readonly Control[]): string => {
  const labels = [...new Set(controls.map((c) => c.label))];
  const more = labels.length - NAMED;
  return `${labels.slice(0, NAMED).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
};

/** Then its browser is signed in already, whatever the page keeps that in. */
const signsInOnPage = (ctx: Context, as: KeyboardPage["as"]): boolean => {
  const signIn = as && ctx.config.accounts?.[as]?.signIn;
  return !!signIn && isPageSignIn(signIn);
};

/** A page in the browser of `as`, signed in there when signing in was a request. */
async function pageAs(ctx: Context, as: KeyboardPage["as"]): Promise<Page> {
  const browser = await ctx.browser();
  const session = as ? await ctx.account(as) : undefined;
  if (session?.token && session.cookies.length === 0 && !signsInOnPage(ctx, as))
    throw new CantTry(
      `${session.label} signs in with a token, which a page can't be given. Write its sign-in as a "page" with "fields" to walk pages as it.`,
    );
  const page = await browser.page(as);
  if (session) await page.setCookies(ctx.base, session.cookies);
  return page;
}

interface Walked {
  walk: Walk;
  axe: AxeProblem[] | undefined;
}

const walks = new WeakMap<Context, Map<string, Promise<Walked>>>();

/** One walk per page a run; every keyboard check reads the same one. */
function walkOf(
  ctx: Context,
  project: string,
  entry: KeyboardPage,
): Promise<Walked> {
  const known = walks.get(ctx) ?? new Map<string, Promise<Walked>>();
  walks.set(ctx, known);
  const key = `${entry.as ?? ""} ${entry.page}`;
  const walked = known.get(key) ?? walkOnce(ctx, project, entry);
  known.set(key, walked);
  return walked;
}

async function walkOnce(
  ctx: Context,
  project: string,
  { page: address, as }: KeyboardPage,
): Promise<Walked> {
  const page = await pageAs(ctx, as);
  try {
    await page.goto(ctx.at(address));
    const [at, status] = [await page.url(), await page.status()];
    if (at.origin !== ctx.base.origin)
      throw new CantTry(`${address} sent the browser to ${at.host}.`);
    if (!samePlace(ctx.at(address), at))
      throw new CantTry(
        `${address} sent the browser to ${at.pathname}.${as ? "" : ' If it needs signing in, add "as": "a" to it.'}`,
      );
    if (status >= 400) throw new CantTry(`${address} answered ${status}.`);
    const source = findAxe(project);
    const axe = source ? await runAxe(page, source) : undefined;
    return { axe, walk: await walkPage(page) };
  } finally {
    await page.close();
  }
}

type Judge = (at: string, walked: Walked) => Outcome;

const onEveryPage =
  (project: string, judge: Judge): Check["run"] =>
  (ctx) =>
    forEachIn(ctx, "pages", async (entry) =>
      judge(entry.page, await walkOf(ctx, project, entry)),
    );

const reach: Judge = (at, { walk }) => {
  if (walk.unreachable.length > 0)
    return brokeIn(`On ${at}, Tab never gets to ${named(walk.unreachable)}.`);
  if (walk.frame)
    return unproven(
      `On ${at}, the focus went into an embedded page and the rest could not be followed.`,
    );
  if (walk.trap)
    return notTried(`${at} was not walked to the end: Tab got stuck.`);
  return walk.controls.length === 0
    ? notTried(`${at} has nothing to click or fill in.`)
    : held(`On ${at}, Tab gets to all ${walk.controls.length} controls.`);
};

const trap: Judge = (at, { walk }) =>
  walk.trap
    ? brokeIn(`On ${at}, Tab gets stuck at ${walk.trap.label}.`)
    : held(`On ${at}, Tab never gets stuck.`);

const seen: Judge = (at, { walk }) =>
  walk.unseen.length > 0
    ? brokeIn(
        `On ${at}, nothing shows that the focus is on ${named(walk.unseen)}.`,
      )
    : held(`On ${at}, you can see where the focus is.`);

const press: Judge = (at, { walk }) =>
  walk.dead.length > 0
    ? brokeIn(`On ${at}, Enter and Space do nothing on ${named(walk.dead)}.`)
    : held(`On ${at}, Enter or Space works on every control tried.`);

const names: Judge = (at, { walk }) =>
  walk.nameless.length > 0
    ? brokeIn(
        `On ${at}, a screen reader has nothing to read out for ${named(walk.nameless)}.`,
      )
    : held(`On ${at}, every control has a name.`);

const axe: Judge = (at, walked) => {
  if (!walked.axe)
    return notTried("the project doesn't have axe-core installed.");
  return walked.axe.length > 0
    ? brokeIn(
        `On ${at}: ${walked.axe.map((p) => `${p.help} (${p.count})`).join("; ")}.`,
      )
    : held(`On ${at}, axe found nothing serious.`);
};

async function byKeyboardAlone(ctx: Context): Promise<Outcome> {
  const steps = ctx.section("keyboardPath");
  if (!mayWrite(ctx.client.rules, ctx.base))
    return notTried(
      `the steps could change something on ${ctx.base.host}; add --allow-writes to let them.`,
    );
  const page = await pageAs(ctx, undefined);
  try {
    const problem = await followSteps(page, fillIn(steps, ctx.env), ctx.base);
    return problem
      ? brokeIn(`${problem}.`)
      : held(`All ${steps.length} steps worked with the keyboard alone.`);
  } finally {
    await page.close();
  }
}

export const keyboardChecks = (project: string): Check[] => [
  {
    id: "keys.reach",
    title: "Tab gets to everything",
    run: onEveryPage(project, reach),
  },
  {
    id: "keys.trap",
    title: "Tab never gets stuck",
    run: onEveryPage(project, trap),
  },
  {
    id: "keys.focus",
    title: "You can see where you are",
    run: onEveryPage(project, seen),
  },
  {
    id: "keys.press",
    title: "Enter and Space work",
    run: onEveryPage(project, press),
  },
  {
    id: "keys.names",
    title: "Every control has a name",
    run: onEveryPage(project, names),
  },
  {
    id: "keys.axe",
    title: "Automatic accessibility check (axe)",
    run: onEveryPage(project, axe),
  },
  {
    id: "keys.path",
    title: "Your own steps, by keyboard alone",
    run: (ctx) => attempt(() => byKeyboardAlone(ctx)),
  },
];
