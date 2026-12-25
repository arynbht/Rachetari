import { createHmac, randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";

import { isJustThePage, isOk } from "../answers.js";
import type { Answer, Send } from "../client.js";
import { fillIn, type Payment } from "../config.js";
import { type Context, forEachIn } from "../context.js";
import {
  brokeIn,
  CantTry,
  held,
  notTried,
  type Outcome,
  unproven,
} from "../outcome.js";
import { requestOf } from "../session.js";
import type { Check } from "./check.js";

const DEFAULT_HEADER = "stripe-signature";
/** Many apps mark an order paid a moment after they answer. */
const LOOKS = 3;
const BETWEEN_LOOKS_MS = 700;

const addressOf = (p: Payment): string => p.request.split(" ")[1] ?? p.request;

/** What the order says now, as account A when there is one. */
async function order(
  ctx: Context,
  payment: Payment,
): Promise<string | undefined> {
  if (!payment.paid) return undefined;
  const as = ctx.config.accounts?.a ? await ctx.account("a") : undefined;
  const answer = await ctx.client.open(ctx.at(payment.paid.read), as);
  if (!isOk(answer))
    throw new CantTry(
      `the order at ${payment.paid.read} could not be opened (${answer.status}).`,
    );
  return answer.body;
}

async function becamePaid(ctx: Context, payment: Payment): Promise<boolean> {
  for (let look = 0; look < LOOKS; look++) {
    if (look > 0) await wait(BETWEEN_LOOKS_MS);
    const now = await order(ctx, payment);
    if (now?.includes(payment.paid?.shows ?? "")) return true;
  }
  return false;
}

async function startUnpaid(ctx: Context, payment: Payment): Promise<void> {
  const before = await order(ctx, payment);
  if (payment.paid && before?.includes(payment.paid.shows))
    throw new CantTry(
      `the order at ${payment.paid.read} is already paid. Make a new unpaid test order and use that one.`,
    );
}

const madeUpSignature = (): string =>
  `t=${Math.floor(Date.now() / 1000)},v1=${randomBytes(32).toString("hex")}`;

async function sendForged(
  ctx: Context,
  payment: Payment,
  signature: string | undefined,
): Promise<Outcome> {
  const how = signature ? "with a made-up signature" : "with no signature";
  const request = requestOf(payment, ctx.base, ctx.env);
  const answer = await ctx.client.send({
    ...request,
    headers: {
      ...request.headers,
      ...(signature
        ? { [payment.signatureHeader ?? DEFAULT_HEADER]: signature }
        : {}),
    },
  });
  return judge(ctx, payment, answer, how);
}

async function judge(
  ctx: Context,
  payment: Payment,
  answer: Answer,
  how: string,
): Promise<Outcome> {
  const at = addressOf(payment);
  if (answer.status === 404 || answer.status === 405)
    return notTried(`${at} answered ${answer.status}; check the address.`);
  if (isJustThePage(answer, ctx.nonsense))
    return notTried(`${at} shows everyone the same page; check the address.`);
  if (payment.paid && (await becamePaid(ctx, payment)))
    return brokeIn(
      `A fake payment ${how}, sent to ${at}, marked the order as paid.`,
      answer.repeat,
    );
  if ([400, 401, 403].includes(answer.status))
    return held(`${at} refused a fake payment ${how} (${answer.status}).`);
  if (payment.paid && isOk(answer))
    return held(
      `${at} answered ${answer.status} to a fake payment ${how}, but the order stayed unpaid.`,
    );
  return unproven(
    `${at} answered ${answer.status} to a fake payment ${how}.${payment.paid ? "" : ' Add "paid" (an order to read, and the words it shows once paid) to see whether it counted.'}`,
    answer.repeat,
  );
}

export const fakePayment: Check = {
  id: "sec.webhook",
  title: "A fake payment",
  run: (ctx) =>
    forEachIn(ctx, "payments", async (payment) => {
      await startUnpaid(ctx, payment);
      const unsigned = await sendForged(ctx, payment, undefined);
      if (unsigned.result === "broke in" || unsigned.result === "not tried")
        return unsigned;
      return [unsigned, await sendForged(ctx, payment, madeUpSignature())];
    }),
};

/** An event as Stripe signs it: HMAC-SHA256 of `<time>.<body>`. */
function signed(ctx: Context, payment: Payment): Send {
  if (!payment.secret)
    throw new CantTry(
      'a real event can\'t be repeated without "secret", the name of the variable with the signing secret (Stripe).',
    );
  const { body = "", ...request } = requestOf(payment, ctx.base, ctx.env);
  const secret = fillIn(payment.secret, ctx.env);
  const time = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", secret)
    .update(`${time}.${body}`)
    .digest("hex");
  const header = payment.signatureHeader ?? DEFAULT_HEADER;
  return {
    ...request,
    body,
    headers: { ...request.headers, [header]: `t=${time},v1=${v1}` },
    shownHeaders: {
      ...request.shownHeaders,
      [header]: `<signed with ${payment.secret}>`,
    },
  };
}

async function repeatPayment(ctx: Context, payment: Payment): Promise<Outcome> {
  const at = addressOf(payment);
  if (!payment.paid)
    return notTried('repeating a payment needs "paid", the order to look at.');
  const event = signed(ctx, payment);
  const first = await ctx.client.send(event);
  if (!isOk(first))
    return notTried(
      `${at} refused a correctly signed event (${first.status}); check "secret" and the event.`,
    );
  if (!(await becamePaid(ctx, payment)))
    return unproven(
      "A correctly signed event did not mark the order as paid, so repeating it proves nothing.",
      first.repeat,
    );
  await wait(BETWEEN_LOOKS_MS);
  const once = await order(ctx, payment);
  if (once !== (await order(ctx, payment)))
    return unproven(
      `${payment.paid.read} changes each time it is read, so a second payment can't be told apart.`,
    );
  const second = await ctx.client.send(event);
  await wait(BETWEEN_LOOKS_MS);
  return once === (await order(ctx, payment))
    ? held(
        `Sending the same payment to ${at} twice changed nothing the second time.`,
      )
    : brokeIn(
        `The same payment sent to ${at} twice counted twice.`,
        second.repeat,
      );
}

export const repeatedPayment: Check = {
  id: "sec.webhook",
  title: "The same payment sent twice",
  run: (ctx) => forEachIn(ctx, "payments", (p) => repeatPayment(ctx, p)),
};
