import { compare, isOk, isRefusal } from "../answers.js";
import type { Address } from "../config.js";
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
import { type Cookie, requestOf } from "../session.js";
import type { Check } from "./check.js";

/** Cookies a page is meant to read, or that say nothing about who is signed in. */
const HARMLESS = /csrf|xsrf|theme|locale|lang|consent/i;

function weaknesses(cookie: Cookie, https: boolean): string[] {
  return [
    ...(cookie.httpOnly
      ? []
      : ["any script on the page can read it (HttpOnly)"]),
    ...(cookie.secure || !https
      ? []
      : ["it also goes over plain HTTP (Secure)"]),
    ...(cookie.sameSite === undefined || cookie.sameSite === "None"
      ? ["other sites can make a browser send it (SameSite)"]
      : []),
  ];
}

export const signInCookie: Check = {
  id: "sec.session",
  title: "The sign-in cookie",
  run: (ctx) =>
    attempt(async () => {
      const a = await ctx.account("a");
      const cookies = a.cookies.filter((c) => !HARMLESS.test(c.name));
      if (cookies.length === 0)
        return notTried("signing in gives a token, not a cookie.");
      const https = ctx.base.protocol === "https:";
      const weak = cookies.flatMap((c) => {
        const why = weaknesses(c, https);
        return why.length === 0
          ? []
          : [brokeIn(`The cookie "${c.name}" is open: ${why.join("; ")}.`)];
      });
      return weak.length > 0
        ? weak
        : held(
            `The sign-in cookie is closed to scripts and other sites.${https ? "" : " Secure is only checked on an https address."}`,
          );
    }),
};

function somethingPrivate(ctx: Context): Address {
  const address = [
    ...(ctx.config.private ?? []),
    ...(ctx.config.records ?? []),
  ].find((x) => !x.read.includes("<"));
  if (!address)
    throw new CantTry(
      'it takes an address under "private" or "records" to see whether signing out worked.',
    );
  return address;
}

/** A stolen copy of the session, used after its owner signed out. */
async function useAfterSignOut(ctx: Context): Promise<Outcome> {
  const signOut = ctx.section("signOut");
  const address = somethingPrivate(ctx);
  const url = ctx.at(address.read);
  const a = await ctx.account("a");
  const before = await ctx.client.open(url, a);
  if (!isOk(before) || isRefusal(url, before))
    return notTried(
      `account A could not open ${address.read} (${before.status}).`,
    );
  const out = await ctx.client.send({
    ...requestOf(signOut, ctx.base, ctx.env),
    as: a,
    changes: false,
  });
  if (out.status >= 400)
    return notTried(`signing out did not work (${out.status}).`);
  const after = await ctx.client.open(url, a);
  if (isRefusal(url, after))
    return held("After signing out, the old session no longer works.");
  switch (compare(before, after, await ctx.shownToAll(), address.shows)) {
    case "theirs":
      return brokeIn(
        `After signing out, a copy of the old session still opens ${address.read}.`,
        after.repeat,
      );
    case "none":
      return held("After signing out, the old session shows nothing private.");
    default:
      return unproven(
        `After signing out, ${address.read} still answered; whether that is private can't be told. Add "shows" to it.`,
        after.repeat,
      );
  }
}

export const signedOutSession: Check = {
  id: "sec.session",
  title: "The old session after signing out",
  run: (ctx) => attempt(() => useAfterSignOut(ctx)),
};
