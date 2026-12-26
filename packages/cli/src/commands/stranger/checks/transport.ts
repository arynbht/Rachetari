import { isPrivateHost } from "../hosts.js";
import {
  attempt,
  brokeIn,
  CantTry,
  held,
  notTried,
  type Outcome,
} from "../outcome.js";
import type { Check } from "./check.js";
import type { Context } from "../context.js";

async function plainHttp(ctx: Context): Promise<Outcome> {
  try {
    const answer = await ctx.client.send({
      url: new URL(`http://${ctx.base.hostname}/`),
    });
    const to = answer.headers.get("location") ?? "";
    return answer.status >= 300 && answer.status < 400 && /^https:/i.test(to)
      ? held("Plain HTTP is sent on to HTTPS.")
      : brokeIn(
          "The site also answers on plain HTTP, where anyone on the way can read it.",
          answer.repeat,
        );
  } catch (e) {
    if (!(e instanceof CantTry)) throw e;
    return ctx.base.protocol === "https:"
      ? held("Nothing answers on plain HTTP.")
      : notTried(e.message);
  }
}

export const transport: Check = {
  id: "sec.transport",
  title: "Traffic anyone on the way can read",
  run: (ctx) =>
    attempt(async () => {
      if (isPrivateHost(ctx.base.hostname))
        return notTried(
          "HTTPS only means something on the real address. Run this on staging too.",
        );
      const age = /max-age=(\d+)/i.exec(
        ctx.home.headers.get("strict-transport-security") ?? "",
      )?.[1];
      return [
        await plainHttp(ctx),
        Number(age) > 0
          ? held("Browsers are told to always use HTTPS.")
          : brokeIn(
              "Browsers are not told to always use HTTPS (Strict-Transport-Security).",
              ctx.home.repeat,
            ),
      ];
    }),
};

function missingHeaders(ctx: Context): string[] {
  const { headers, body } = ctx.home;
  const policy = headers.get("content-security-policy") ?? "";
  const inPage = /<meta[^>]+content-security-policy/i.test(body);
  return [
    ...(policy || inPage
      ? []
      : ["scripts from anywhere can run (Content-Security-Policy)"]),
    ...(/frame-ancestors/i.test(policy) || headers.has("x-frame-options")
      ? []
      : ["another site can hide it in a frame (frame-ancestors)"]),
    ...(/nosniff/i.test(headers.get("x-content-type-options") ?? "")
      ? []
      : ["browsers may guess file types (X-Content-Type-Options: nosniff)"]),
    ...(headers.has("referrer-policy") ||
    /<meta[^>]+name=["']referrer/i.test(body)
      ? []
      : ["addresses leak to other sites (Referrer-Policy)"]),
  ];
}

export const headers: Check = {
  id: "sec.headers",
  title: "Protective headers",
  run: async (ctx) => {
    const missing = missingHeaders(ctx);
    return [
      missing.length === 0
        ? held("The first page sends all four protective headers.")
        : brokeIn(
            `The first page leaves out ${missing.length} of 4: ${missing.join("; ")}.`,
            ctx.home.repeat,
          ),
    ];
  },
};
