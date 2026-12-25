import { setTimeout as wait } from "node:timers/promises";

import { fillIn, type PageSignIn } from "../config.js";
import { CantTry } from "../outcome.js";
import { createSession, type Session } from "../session.js";
import { LABEL, type Who } from "../who.js";
import type { Browser } from "./browser.js";
import { focusNamed } from "./steps.js";

const SIGN_IN_MS = 10_000;

/** Signs in on the page itself, in the account's own browser, and keeps what it was given. */
export async function signInOnPage(
  browser: Browser,
  signIn: PageSignIn,
  who: Who,
  base: URL,
  env: NodeJS.ProcessEnv,
): Promise<Session> {
  const fields = fillIn(signIn.fields, env);
  const page = await browser.page(who);
  try {
    await page.goto(new URL(signIn.page, base));
    const given = async () =>
      (await page.cookies())
        .filter((c) => base.hostname.endsWith(c.domain.replace(/^\./, "")))
        .map(({ name, value, httpOnly, secure, sameSite }) => ({
          name,
          value,
          httpOnly,
          secure,
          sameSite,
        }));
    const before = new Map((await given()).map((c) => [c.name, c.value]));
    for (const [name, value] of Object.entries(fields)) {
      await focusNamed(page, name);
      await page.type(value);
    }
    if (signIn.button) await focusNamed(page, signIn.button);
    await page.press("Enter");

    const until = Date.now() + SIGN_IN_MS;
    while (Date.now() < until) {
      await wait(300);
      const cookies = await given();
      const token = page.tokenSentTo(base.host);
      if (token || cookies.some((c) => before.get(c.name) !== c.value)) {
        await wait(500);
        return createSession(LABEL[who], [base.host], await given(), token);
      }
    }
    throw new CantTry(
      `${LABEL[who]} could not sign in at ${signIn.page}: nothing was given back within ${SIGN_IN_MS / 1000} seconds. Check the account and its password.`,
    );
  } finally {
    await page.close();
  }
}
