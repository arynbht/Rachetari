import { isOk, jsonOf } from "../answers.js";
import type { Answer } from "../client.js";
import type { Context } from "../context.js";
import {
  attempt,
  brokeIn,
  CantTry,
  forEachOf,
  held,
  type Outcome,
  unproven,
} from "../outcome.js";
import type { Check } from "./check.js";

/** Runs `judge` on every private answer account A gets. */
function onOwnAnswers(
  ctx: Context,
  judge: (at: string, answer: Answer) => Outcome,
): Promise<Outcome[]> {
  return attempt(async () => {
    const { private: own = [], records = [] } = ctx.config;
    const addresses = [...own, ...records]
      .map((x) => x.read)
      .filter((read) => !read.includes("<"));
    if (addresses.length === 0)
      throw new CantTry(
        'stranger.json names no address under "private" or "records".',
      );
    const a = await ctx.account("a");
    return forEachOf(addresses, async (at) => {
      const answer = await ctx.client.open(ctx.at(at), a);
      if (!isOk(answer))
        throw new CantTry(`account A could not open ${at} (${answer.status}).`);
      return judge(at, answer);
    });
  });
}

const NEVER_SENT =
  /^(password|passwd|pwd|pass_?hash|password_?(hash|digest|salt)|hashed_?password|encrypted_?password|salt|(reset|recovery|refresh|verification|confirmation|invite)_?token|(totp|mfa|otp|two_?factor)_?secret|client_?secret|secret_?key|private_?key|service_?role(_?key)?)$/i;
const HASH = /\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}|\$argon2(id|i|d)\$|\$scrypt\$/;

function secretFields(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(secretFields);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) =>
    typeof v === "string" && v !== "" && (NEVER_SENT.test(k) || HASH.test(v))
      ? [k]
      : secretFields(v),
  );
}

export const extraFields: Check = {
  id: "sec.data.extra",
  title: "Private fields nobody asked for",
  run: (ctx) =>
    onOwnAnswers(ctx, (at, answer) => {
      const fields = [...new Set(secretFields(jsonOf(answer)))];
      if (fields.length > 0)
        return brokeIn(`${at} also sends ${fields.join(", ")}.`, answer.repeat);
      return HASH.test(answer.body)
        ? brokeIn(`${at} holds a password hash.`, answer.repeat)
        : held(`${at} sends no password, hash or reset token.`);
    }),
};

const SHARED = /\bpublic\b|s-maxage=[1-9]/i;
const KEPT_PRIVATE = /\b(private|no-store|no-cache)\b/i;

export const cachedAnswers: Check = {
  id: "sec.cache.private",
  title: "Private answers in a shared cache",
  run: (ctx) =>
    onOwnAnswers(ctx, (at, answer) => {
      const rule = [
        answer.headers.get("cache-control"),
        answer.headers.get("cdn-cache-control"),
      ].join(", ");
      if (SHARED.test(rule))
        return brokeIn(
          `${at} tells caches they may keep it and give it to others.`,
          answer.repeat,
        );
      return KEPT_PRIVATE.test(rule)
        ? held(`${at} tells caches not to share it.`)
        : unproven(
            `${at} says nothing to caches. Send "Cache-Control: private, no-store".`,
            answer.repeat,
          );
    }),
};
