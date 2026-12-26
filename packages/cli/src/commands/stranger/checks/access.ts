import {
  compare,
  isCatchAll,
  isNoAnswer,
  isOk,
  isRefusal,
  jsonOf,
  pieces,
} from "../answers.js";
import type { Answer, Visitor } from "../client.js";
import type { Address, RecordAddress } from "../config.js";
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
import type { Session } from "../session.js";
import type { Check } from "./check.js";
import { ownChangeWorks, tryChange } from "./change.js";

const PERSONAL =
  /"(e-?mail|phone|address|first_?name|last_?name|full_?name|birth\w*)"\s*:\s*"[^"]+"/i;

interface Reader {
  who: string;
  as?: Visitor;
}

const path = (a: Address): string => a.read.replace(/^GET /, "");

/** What `owner` gets there, once it is clear that the owner gets something of their own. */
async function ownersAnswer(
  ctx: Context,
  address: Address,
  owner: Session,
): Promise<Answer> {
  const url = ctx.at(path(address));
  const answer = await ctx.client.open(url, owner);
  if (!isOk(answer) || isRefusal(url, answer))
    throw new CantTry(
      `${owner.label} could not open ${path(address)} either (${answer.status}); check the address.`,
    );
  return answer;
}

async function openAsOther(
  ctx: Context,
  address: Address,
  owner: Session,
  reader: Reader,
): Promise<Outcome> {
  const url = ctx.at(path(address));
  const theirs = await ownersAnswer(ctx, address, owner);
  const got = await ctx.client.open(url, reader.as);
  if (isRefusal(url, got))
    return held(`${reader.who} was turned away from ${path(address)}.`);
  if (!isOk(got))
    return unproven(
      `${path(address)} failed (${got.status}) when ${reader.who} opened it.`,
      got.repeat,
    );
  const shared = await ctx.shownToAll(reader.as);
  switch (compare(theirs, got, shared, address.shows)) {
    case "theirs":
      return brokeIn(
        `${reader.who} opened ${path(address)} and got ${owner.label}'s data.`,
        got.repeat,
      );
    case "part":
      return unproven(
        `${reader.who} got part of what ${owner.label} gets at ${path(address)}. Add "shows" with words only ${owner.label}'s page has.`,
        got.repeat,
      );
    case "nothing to compare":
      return notTried(
        `${path(address)} shows everyone the same page. Give the address its data comes from, or add "shows".`,
      );
    case "none":
      return held(
        `${reader.who} opened ${path(address)} and got none of ${owner.label}'s data.`,
      );
  }
}

/** Without an account there is nothing to compare with: only what is plainly personal counts. */
async function openAsStranger(
  ctx: Context,
  address: Address,
): Promise<Outcome> {
  const url = ctx.at(path(address));
  const got = await ctx.client.open(url);
  if (isRefusal(url, got))
    return held(
      `A stranger was turned away from ${path(address)} (${got.status}).`,
    );
  if (isCatchAll(got, ctx.nonsense))
    return notTried(
      `${path(address)} shows everyone the same page. Give the address its data comes from.`,
    );
  const personal =
    PERSONAL.test(got.body) ||
    (address.shows !== undefined && got.body.includes(address.shows));
  if (isOk(got) && personal)
    return brokeIn(
      `A stranger opened ${path(address)} and got private data.`,
      got.repeat,
    );
  if (isOk(got) && jsonOf(got) !== undefined && pieces(got.body).size === 0)
    return held(`${path(address)} gave a stranger an empty answer.`);
  return unproven(
    `${path(address)} answered a stranger (${got.status}), but whether that is private can't be told without account A.`,
    got.repeat,
  );
}

const STRANGER: Reader = { who: "A stranger" };

async function asStranger(ctx: Context, address: Address): Promise<Outcome> {
  const a = await ctx.accountIfAny();
  return a
    ? openAsOther(ctx, address, a, STRANGER)
    : openAsStranger(ctx, address);
}

export const withoutSigningIn: Check = {
  id: "sec.auth.missing",
  title: "Private addresses without signing in",
  run: async (ctx) => {
    const outcomes = [
      ...(await forEachIn(ctx, "private", (a) => asStranger(ctx, a))),
      ...(await forEachIn(ctx, "records", (a) => asStranger(ctx, a))),
    ];
    return [...outcomes, ...(await changesBy(ctx, STRANGER))];
  },
};

/** Only records with a "change" can be changed; the rest are not a gap worth a line. */
async function changesBy(ctx: Context, by: Reader): Promise<Outcome[]> {
  if (!ctx.config.records?.some((r) => r.change)) return [];
  return forEachIn(ctx, "records", async (record) =>
    record.change ? changeAsOther(ctx, record, by) : [],
  );
}

async function changeAsOther(
  ctx: Context,
  record: RecordAddress,
  by: Reader,
): Promise<Outcome> {
  const owner = await ctx.account("a");
  await ownChangeWorks(ctx, record, owner);
  const { done, answer } = await tryChange(ctx, record, owner, (change) => ({
    ...change,
    as: by.as,
  }));
  if (done)
    return brokeIn(
      `${by.who} changed ${owner.label}'s record at ${path(record)}.`,
      answer.repeat,
    );
  if (isNoAnswer(answer))
    return unproven(
      `${by.who}'s change at ${path(record)} failed (${answer.status}), which is not the same as being refused.`,
      answer.repeat,
    );
  return held(
    `${by.who} could not change ${owner.label}'s record at ${path(record)} (${answer.status}).`,
  );
}

export const otherPeoplesRecords: Check = {
  id: "sec.access.records",
  title: "Other people's records",
  run: (ctx) =>
    attempt(async () => {
      ctx.section("records");
      const [a, b] = [await ctx.account("a"), await ctx.account("b")];
      const reader: Reader = { who: "Account B", as: b };
      return [
        ...(await forEachIn(ctx, "records", (r) =>
          openAsOther(ctx, r, a, reader),
        )),
        ...(await changesBy(ctx, reader)),
      ];
    }),
};

const REFUSAL_WORDS =
  /not (allowed|authori[sz]ed|permitted)|unauthori[sz]ed|forbidden|denied|no permission|sign in|log in/i;

async function openAdmin(
  ctx: Context,
  address: Address,
  as: Visitor,
): Promise<Outcome> {
  const url = ctx.at(path(address));
  const got = await ctx.client.open(url, as);
  if (isRefusal(url, got))
    return held(
      `${as.label} was turned away from ${path(address)} (${got.status}).`,
    );
  if (address.shows && isOk(got))
    return got.body.includes(address.shows)
      ? brokeIn(
          `${as.label}, an ordinary user, opened ${path(address)}.`,
          got.repeat,
        )
      : held(
          `${as.label} opened ${path(address)} and saw none of its content.`,
        );
  if (isCatchAll(got, ctx.nonsense))
    return notTried(
      `${path(address)} shows everyone the same page. Give the address its data comes from.`,
    );
  const data = isOk(got) && jsonOf(got) !== undefined;
  if (data && pieces(got.body).size > 0 && !REFUSAL_WORDS.test(got.body))
    return brokeIn(
      `${as.label}, an ordinary user, got data from ${path(address)}.`,
      got.repeat,
    );
  return unproven(
    `${path(address)} answered ${as.label} (${got.status}), but not clearly with admin content. Add "shows" with words only an admin should see.`,
    got.repeat,
  );
}

export const ordinaryUserOnAdmin: Check = {
  id: "sec.access.role",
  title: "Admin addresses as an ordinary user",
  run: (ctx) =>
    attempt(async () => {
      ctx.section("admin");
      const as = await ctx.account(ctx.config.accounts?.b ? "b" : "a");
      return forEachIn(ctx, "admin", (address) => openAdmin(ctx, address, as));
    }),
};
