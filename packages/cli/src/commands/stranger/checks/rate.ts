import { isJustThePage, isOk } from "../answers.js";
import type { Answer, Send, Visitor } from "../client.js";
import { type Account, isPageSignIn, type RequestSpec } from "../config.js";
import type { Context } from "../context.js";
import {
  attempt,
  brokeIn,
  CantTry,
  held,
  notTried,
  type Outcome,
  unproven,
} from "../outcome.js";
import { requestOf } from "../session.js";
import type { Check } from "./check.js";

export const BURST = 30;
const AT_ONCE = 5;

const LIMITED = /too many|rate.?limit|slow down/i;

const isLimited = (first: Answer, a: Answer): boolean =>
  a.status === 429 ||
  a.status === 423 ||
  (a.status === 403 && first.status !== 403) ||
  LIMITED.test(a.body);

interface Burst {
  first: Answer;
  sent: number;
  /** How many went through before the site said stop. */
  limitedAfter?: number;
}

/** A short, capped burst that stops as soon as the site does what it should. */
async function burst(ctx: Context, one: Send, times: number): Promise<Burst> {
  const request = { ...one, changes: true };
  const first = await ctx.client.send(request);
  if (isLimited(first, first)) return { first, sent: 1, limitedAfter: 0 };
  let sent = 1;
  while (sent < times) {
    const count = Math.min(AT_ONCE, times - sent);
    const answers = await Promise.all(
      Array.from({ length: count }, () => ctx.client.send(request)),
    );
    sent += count;
    if (answers.some((a) => isLimited(first, a)))
      return { first, sent, limitedAfter: sent };
  }
  return { first, sent };
}

const PASSWORD = /pass|pwd|pin|code/i;

/** Account A's own sign-in with a password that is wrong. */
function wrongPassword(ctx: Context, account: Account | undefined): Send {
  if (!account) throw new CantTry("there is no test account to sign in with.");
  if (isPageSignIn(account.signIn))
    throw new CantTry(
      'account A signs in on a page. Give it as a "request" to try many wrong passwords.',
    );
  const wrong = (values: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(values).map(([k, v]) => [
        k,
        PASSWORD.test(k) ? "wrong-password-from-the-stranger-test" : v,
      ]),
    );
  const { json, form, ...rest } = account.signIn;
  const spec: RequestSpec = {
    ...rest,
    ...(json ? { json: wrong(json as Record<string, unknown>) } : {}),
    ...(form ? { form: wrong(form) as Record<string, string> } : {}),
  };
  return requestOf(spec, ctx.base, ctx.env);
}

export const manyPasswords: Check = {
  id: "sec.rate",
  title: "Trying many passwords",
  run: (ctx) =>
    attempt(async () => {
      ctx.section("accounts");
      const request = wrongPassword(ctx, ctx.config.accounts?.a);
      const { first, sent, limitedAfter } = await burst(ctx, request, BURST);
      const at = request.url.pathname;
      if (limitedAfter !== undefined)
        return held(
          `${at} stopped a run of wrong passwords within ${Math.max(limitedAfter, 1)} tries.`,
        );
      if (isJustThePage(first, ctx.nonsense))
        return notTried(
          `${at} shows everyone the same page; check the address.`,
        );
      if ([404, 405].includes(first.status) || first.status >= 500)
        return notTried(`${at} answered ${first.status} to a wrong password.`);
      return brokeIn(
        `${at} answered ${sent} wrong passwords in a row without slowing down.`,
        first.repeat,
      );
    }),
};

async function spend(
  ctx: Context,
  who: string,
  as: Visitor | undefined,
): Promise<Outcome> {
  const { times = BURST, ...spec } = ctx.section("ai");
  const request: Send = {
    ...requestOf(spec, ctx.base, ctx.env),
    as,
    headersOnly: true,
  };
  const most = Math.max(1, Math.min(times, BURST));
  const { first, sent, limitedAfter } = await burst(ctx, request, most);
  const at = request.url.pathname;
  if (limitedAfter !== undefined)
    return held(
      `${at} stopped ${who} within ${Math.max(limitedAfter, 1)} requests.`,
    );
  if (!as && [302, 401, 403].includes(first.status))
    return held(`${at} turned ${who} away (${first.status}).`);
  if (isJustThePage(first, ctx.nonsense))
    return notTried(`${at} shows everyone the same page; check the address.`);
  if (!isOk(first))
    return notTried(
      `${at} answered ${who} with ${first.status}; check what is sent.`,
    );
  return sent < BURST
    ? unproven(
        `${at} answered ${who} ${sent} times in a row; "times" is too low to tell.`,
      )
    : brokeIn(
        `${at} answered ${who} ${sent} times in a row. Each one costs you money.`,
        first.repeat,
      );
}

export const spendMoney: Check = {
  id: "sec.ai.spend",
  title: "Running up your AI bill",
  run: async (ctx) => {
    const stranger = await attempt(() => spend(ctx, "a stranger", undefined));
    if (stranger.some((o) => o.result !== "held")) return stranger;
    const signedIn = await attempt(async () =>
      spend(ctx, "account A", await ctx.account("a")),
    );
    return [...stranger, ...signedIn];
  },
};
