import { isJustThePage, isOk, mustSignIn } from "../answers.js";
import type { Answer, Send, Visitor } from "../client.js";
import {
  type Account,
  type CodeCheck,
  isPageSignIn,
  type RequestSpec,
} from "../config.js";
import { type Context, forEachIn } from "../context.js";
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
/** For what costs money or leaves something behind, sent one at a time. */
export const FEW = 10;

const LIMITED = /too.many|rate.?limit|slow down/i;
/** Only a sign of a limit when the first answer didn't say it. */
const ENDED = /expired|attempts|locked|new code/i;

const isLimited = (first: Answer, a: Answer): boolean =>
  a.status === 429 ||
  a.status === 423 ||
  (a.status === 403 && first.status !== 403) ||
  LIMITED.test(a.body) ||
  (ENDED.test(a.body) && !ENDED.test(first.body));

const isAccepted = (a: Answer): boolean => a.status >= 200 && a.status < 400;

interface Burst {
  first: Answer;
  sent: number;
  /** How many were answered with a yes, or a redirect. */
  accepted: number;
  /** How many went through before the site said stop. */
  limitedAfter?: number;
}

/** A short, capped burst that stops as soon as the site does what it should. */
async function burst(
  ctx: Context,
  next: () => Send,
  times: number,
  atOnce = AT_ONCE,
): Promise<Burst> {
  const send = () => ctx.client.send({ ...next(), changes: true });
  const first = await send();
  let accepted = isAccepted(first) ? 1 : 0;
  if (isLimited(first, first))
    return { first, sent: 1, accepted, limitedAfter: 0 };
  let sent = 1;
  while (sent < times) {
    const count = Math.min(atOnce, times - sent);
    const answers = await Promise.all(Array.from({ length: count }, send));
    sent += count;
    accepted += answers.filter(isAccepted).length;
    if (answers.some((a) => isLimited(first, a)))
      return { first, sent, accepted, limitedAfter: sent };
  }
  return { first, sent, accepted };
}

/** Why the address was no place to try many times, whatever it was sent. */
function wrongAddress(
  ctx: Context,
  at: string,
  first: Answer,
): Outcome | undefined {
  if (isJustThePage(first, ctx.nonsense))
    return notTried(`${at} shows everyone the same page; check the address.`);
  if ([404, 405].includes(first.status) || first.status >= 500)
    return notTried(`${at} answered ${first.status}; check the address.`);
  return undefined;
}

/** The same request with every field that `picks` names made wrong. */
function withWrong(
  spec: RequestSpec,
  picks: (name: string) => boolean,
  wrong: (value: unknown) => unknown,
): RequestSpec {
  const change = (values: object) =>
    Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, picks(k) ? wrong(v) : v]),
    );
  return {
    ...spec,
    ...(spec.json ? { json: change(spec.json) } : {}),
    ...(spec.form ? { form: change(spec.form) as Record<string, string> } : {}),
  };
}

const PASSWORD = /pass|pwd|pin|code/i;

/** Account A's own sign-in with a password that is wrong. */
function wrongPassword(ctx: Context, account: Account | undefined): Send {
  if (!account) throw new CantTry("there is no test account to sign in with.");
  if (isPageSignIn(account.signIn))
    throw new CantTry(
      'account A signs in on a page. Give it as a "request" to try many wrong passwords.',
    );
  const spec = withWrong(
    account.signIn,
    (name) => PASSWORD.test(name),
    () => "wrong-password-from-the-stranger-test",
  );
  return requestOf(spec, ctx.base, ctx.env);
}

export const manyPasswords: Check = {
  id: "sec.rate",
  title: "Trying many passwords",
  run: (ctx) =>
    attempt(async () => {
      ctx.section("accounts");
      const request = wrongPassword(ctx, ctx.config.accounts?.a);
      const { first, sent, limitedAfter } = await burst(
        ctx,
        () => request,
        BURST,
      );
      const at = request.url.pathname;
      if (limitedAfter !== undefined)
        return held(
          `${at} stopped a run of wrong passwords within ${Math.max(limitedAfter, 1)} tries.`,
        );
      return (
        wrongAddress(ctx, at, first) ??
        brokeIn(
          `${at} answered ${sent} wrong passwords in a row without slowing down.`,
          first.repeat,
        )
      );
    }),
};

const CODE = /(code|otp|token|pin)$/i;
const NOT_A_GUESS = /^(country|zip|post|area|currency|lang|promo|csrf|xsrf)/i;
const isCode = (name: string): boolean =>
  CODE.test(name) && !NOT_A_GUESS.test(name);

/** As long as the owner's example and of the same signs, so it is refused as a code. */
function wrongCode(example: unknown): unknown {
  const text = String(example);
  if (text.startsWith("$")) return "777777";
  const wrong = text
    .replace(/\d/g, "7")
    .replace(/[a-z]/g, "a")
    .replace(/[A-Z]/g, "A");
  return typeof example === "number" ? Number(wrong) : wrong;
}

/** Only ever a made-up code: whatever the file holds is replaced before it is sent. */
function wrongCodeRequest(ctx: Context, check: CodeCheck): Send {
  if (!Object.keys({ ...(check.json ?? {}), ...check.form }).some(isCode))
    throw new CantTry(
      `"codes" in stranger.json sends no field whose name ends in code, otp, token or pin, so there is nothing to guess.`,
    );
  return requestOf(withWrong(check, isCode, wrongCode), ctx.base, ctx.env);
}

/** A limit per code only shows while there is one, so one is asked for when possible. */
async function askForCode(ctx: Context, spec: RequestSpec): Promise<void> {
  const request = requestOf(spec, ctx.base, ctx.env);
  const answer = await ctx.client.send({ ...request, changes: true });
  if (!isAccepted(answer) || isJustThePage(answer, ctx.nonsense))
    throw new CantTry(
      `asking for a code at ${request.url.pathname} did not work (${answer.status}); check "askFirst".`,
    );
}

async function guessCodes(ctx: Context, check: CodeCheck): Promise<Outcome> {
  const request = wrongCodeRequest(ctx, check);
  if (check.askFirst) await askForCode(ctx, check.askFirst);
  const { first, sent, limitedAfter } = await burst(ctx, () => request, BURST);
  const at = request.url.pathname;
  if (limitedAfter !== undefined)
    return held(
      `${at} stopped a run of wrong codes within ${Math.max(limitedAfter, 1)} tries.`,
    );
  const elsewhere = wrongAddress(ctx, at, first);
  if (elsewhere) return elsewhere;
  const answered = `${at} answered ${sent} wrong codes in a row without slowing down`;
  return check.askFirst
    ? brokeIn(`${answered}.`, first.repeat)
    : unproven(
        `${answered}, but no code had been asked for, and some sites only count tries against a real one. Add "askFirst", the request that sends a code to an address of yours.`,
        first.repeat,
      );
}

export const manyCodes: Check = {
  id: "sec.rate",
  title: "Guessing one-time codes",
  run: (ctx) => forEachIn(ctx, "codes", (check) => guessCodes(ctx, check)),
};

export const manySignUps: Check = {
  id: "sec.rate",
  title: "Signing up many times",
  run: (ctx) =>
    attempt(async () => {
      const spec = ctx.section("signUp");
      const next = () => requestOf(spec, ctx.base, ctx.env);
      const { first, sent, accepted, limitedAfter } = await burst(
        ctx,
        next,
        FEW,
        1,
      );
      const at = next().url.pathname;
      if (limitedAfter !== undefined)
        return held(
          `${at} stopped a run of sign-ups within ${Math.max(limitedAfter, 1)} tries.`,
        );
      const elsewhere = wrongAddress(ctx, at, first);
      if (elsewhere) return elsewhere;
      if (!isAccepted(first))
        return notTried(
          `${at} answered a sign-up with ${first.status}; check what is sent.`,
        );
      const differs = JSON.stringify(spec).includes("$UNIQUE");
      return accepted === sent && differs
        ? brokeIn(
            `${at} took ${sent} sign-ups in a row without slowing down.`,
            first.repeat,
          )
        : unproven(
            `${at} took ${accepted} of ${sent} sign-ups and never said stop, but they may not all have been new accounts. Put $UNIQUE in what has to be new, such as "you+$UNIQUE@your.domain".`,
            first.repeat,
          );
    }),
};

async function sendMany(
  ctx: Context,
  spec: RequestSpec,
  who: string,
  as?: Visitor,
): Promise<Outcome> {
  const next = () => ({ ...requestOf(spec, ctx.base, ctx.env), as });
  const { first, sent, accepted, limitedAfter } = await burst(
    ctx,
    next,
    FEW,
    1,
  );
  const at = first.url.pathname;
  if (limitedAfter !== undefined)
    return held(
      `${at} stopped ${who} within ${Math.max(limitedAfter, 1)} messages.`,
    );
  const elsewhere = wrongAddress(ctx, at, first);
  if (elsewhere) return elsewhere;
  if (mustSignIn(first)) {
    const a = as ? undefined : await ctx.accountIfAny();
    return a
      ? sendMany(ctx, spec, a.label, a)
      : notTried(
          `${at} turned ${who} away (${first.status}); it takes an account that may send there.`,
        );
  }
  if (!isAccepted(first))
    return notTried(
      `${at} answered ${who} with ${first.status}; check what is sent.`,
    );
  return unproven(
    `${at} took ${accepted} of ${sent} messages from ${who} in a row and never said stop. It may be dropping some without saying so: count how many arrived. If they all did, there is no limit, so add one.`,
    first.repeat,
  );
}

export const manyMessages: Check = {
  id: "sec.rate",
  title: "Sending many emails or texts",
  run: (ctx) =>
    forEachIn(ctx, "messages", (spec) => sendMany(ctx, spec, "a stranger")),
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
  const { first, sent, limitedAfter } = await burst(ctx, () => request, most);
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
