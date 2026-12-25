import { isCatchAll, isNoAnswer } from "../answers.js";
import type { Answer } from "../client.js";
import { fillIn, type RecordAddress } from "../config.js";
import { type Context, forEachIn } from "../context.js";
import {
  attempt,
  brokeIn,
  forEachOf,
  held,
  notTried,
  type Outcome,
  unproven,
} from "../outcome.js";
import { createSession, type Session } from "../session.js";
import { ownChangeWorks, tryChange } from "./change.js";
import type { Check } from "./check.js";

const OTHER_SITE = "https://stranger.example";

/** The other site may read the answer, with the visitor's cookies: the browser's own rule. */
const letsOtherSiteRead = (a: Answer): boolean =>
  a.headers.get("access-control-allow-origin") === OTHER_SITE &&
  a.headers.get("access-control-allow-credentials") === "true";

/** What A's browser sends along when another site starts the request. */
function crossSite(ctx: Context, a: Session): Session | undefined {
  const cookies = a.cookies.filter(
    (c) => c.sameSite === undefined || c.sameSite === "None",
  );
  return cookies.length === 0
    ? undefined
    : createSession(a.label, [ctx.base.host], cookies);
}

/** Anything but a plain post, a browser asks the server about first. */
async function allowedByPreflight(
  ctx: Context,
  record: RecordAddress,
): Promise<boolean> {
  const [method = "POST", address = "/"] =
    record.change?.request.split(" ") ?? [];
  const answer = await ctx.client.send({
    url: ctx.at(address),
    method: "OPTIONS",
    headers: {
      origin: OTHER_SITE,
      "access-control-request-method": method,
      "access-control-request-headers": "content-type",
    },
  });
  return letsOtherSiteRead(answer);
}

/** The bodies a page elsewhere can post without asking first: a form, or plain text. */
function plainPosts(ctx: Context, record: RecordAddress): string[] {
  const change = record.change;
  if (!change?.request.startsWith("POST ")) return [];
  return [
    "text/plain",
    ...(change.form || isFlat(fillIn(change.json, ctx.env))
      ? ["application/x-www-form-urlencoded"]
      : []),
  ];
}

const isFlat = (json: unknown): boolean =>
  typeof json === "object" &&
  json !== null &&
  Object.values(json).every((v) => typeof v !== "object");

const asForm = (body: string): string =>
  body.startsWith("{")
    ? new URLSearchParams(JSON.parse(body) as Record<string, string>).toString()
    : body;

async function forge(ctx: Context, record: RecordAddress): Promise<Outcome> {
  const a = await ctx.account("a");
  await ownChangeWorks(ctx, record, a);
  const sentAlong = crossSite(ctx, a);
  if (!sentAlong)
    return held(
      a.cookies.length === 0
        ? "Signing in gives no cookie, so another site can't act as the visitor."
        : "The sign-in cookie is SameSite, so a browser doesn't send it from another site.",
    );
  const kinds = plainPosts(ctx, record);
  if (await allowedByPreflight(ctx, record)) kinds.push("application/json");
  const failed: Answer[] = [];
  for (const type of kinds) {
    const { done, answer } = await tryChange(ctx, record, a, (change) => ({
      ...change,
      as: sentAlong,
      body: type.includes("form")
        ? asForm(change.body ?? "")
        : (change.body ?? ""),
      shownBody: type.includes("form")
        ? asForm(change.shownBody ?? "")
        : change.shownBody,
      headers: {
        "content-type": type,
        origin: OTHER_SITE,
        "sec-fetch-site": "cross-site",
      },
    }));
    if (done)
      return brokeIn(
        `A page on another site changed ${record.read} using account A's sign-in.`,
        answer.repeat,
      );
    if (isNoAnswer(answer)) failed.push(answer);
  }
  if (failed[0])
    return unproven(
      `A change of ${record.read} from another site failed (${failed[0].status}), which is not the same as being refused.`,
      failed[0].repeat,
    );
  return held(
    `A page on another site could not change ${record.read} using account A's sign-in.`,
  );
}

export const forgedChange: Check = {
  id: "sec.csrf",
  title: "A change sent from another site",
  run: (ctx) =>
    attempt(async () => {
      if (!ctx.section("records").some((r) => r.change))
        return notTried('no entry under "records" has a "change" to send.');
      return forEachIn(ctx, "records", (record) =>
        record.change ? forge(ctx, record) : Promise.resolve([]),
      );
    }),
};

export const readFromOtherSite: Check = {
  id: "sec.cors",
  title: "Reading answers from another site",
  run: (ctx) =>
    attempt(async () => {
      const a = await ctx.accountIfAny();
      const { private: own = [], records = [] } = ctx.config;
      const addresses = [
        "/",
        ...[...own, ...records]
          .map((x) => x.read)
          .filter((read) => !read.includes("<")),
      ];
      return forEachOf(addresses, async (address) => {
        const answer = await ctx.client.open(ctx.at(address), a, {
          origin: OTHER_SITE,
        });
        if (address !== "/" && isCatchAll(answer, ctx.nonsense))
          return notTried(
            `${address} shows everyone the same page; check the address.`,
          );
        if (!letsOtherSiteRead(answer))
          return held(`Another site can't read ${address}.`);
        return a && a.cookies.length === 0
          ? unproven(
              `${address} lets any site read it; signing in uses no cookie, so it may do no harm.`,
              answer.repeat,
            )
          : brokeIn(
              `Any site can read ${address} as whoever is signed in.`,
              answer.repeat,
            );
      });
    }),
};
