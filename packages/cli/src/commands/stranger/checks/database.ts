import { isOk, jsonOf } from "../answers.js";
import type { Answer, Visitor } from "../client.js";
import { fillIn } from "../config.js";
import type { Context } from "../context.js";
import {
  attempt,
  brokeIn,
  CantTry,
  forEachOf,
  held,
  notTried,
  type Outcome,
  unproven,
} from "../outcome.js";
import type { Check } from "./check.js";
import { servedScripts } from "./served-scripts.js";

/** The project's Supabase, as anyone can reach it with the key from the page. */
interface Database {
  url: URL;
  key: string;
  shownKey: string;
}

const SUPABASE_URL = /https:\/\/[a-z0-9]{8,40}\.supabase\.co/;
const PUBLIC_KEY =
  /\bsb_publishable_[\w-]{16,}|\beyJ[\w-]{8,}\.eyJ[\w-]{8,}\.[\w-]{8,}/;

/** From stranger.json, or read out of the site's own scripts, as a stranger would. */
async function findDatabase(ctx: Context): Promise<Database> {
  if (ctx.config.supabase) {
    const named = ctx.section("supabase");
    const { url, key } = fillIn({ url: named.url, key: named.key }, ctx.env);
    return { url: new URL(url), key, shownKey: named.key };
  }
  const { pages, scripts } = await servedScripts(ctx);
  const text = [...pages, ...scripts].map((f) => f.body).join("\n");
  const url = SUPABASE_URL.exec(text)?.[0];
  const key = PUBLIC_KEY.exec(text)?.[0];
  if (!url || !key)
    throw new CantTry(
      'stranger.json has no "supabase", and the pages name no Supabase database. Other databases are not looked at.',
    );
  return { url: new URL(url), key, shownKey: "<the public key from the page>" };
}

interface Ask {
  path: string;
  body?: string;
  as?: Visitor | undefined;
}

/** A read with the public key, as a stranger or, with the same key, as someone signed in. */
function ask(
  ctx: Context,
  db: Database,
  { path, body, as }: Ask,
): Promise<Answer> {
  return ctx.client.send({
    url: new URL(path, db.url),
    as,
    headers: {
      apikey: db.key,
      ...(as ? {} : { authorization: `Bearer ${db.key}` }),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    shownHeaders: {
      apikey: db.shownKey,
      ...(as ? {} : { authorization: `Bearer ${db.shownKey}` }),
    },
    ...(body ? { method: "POST", body, changes: false } : {}),
  });
}

const rows = (a: Answer): number => {
  const list = isOk(a) ? jsonOf(a) : undefined;
  return Array.isArray(list) ? list.length : 0;
};

/** A signed-in account the database itself knows, to tell "empty" from "hidden". */
async function insider(
  ctx: Context,
  db: Database,
): Promise<Visitor | undefined> {
  const a = await ctx.accountIfAny();
  return a?.token && a.headersFor(db.url)["authorization"] ? a : undefined;
}

interface Place {
  /** `table orders`, `bucket receipts`. */
  name: string;
  ask: Ask;
  open: string;
}

async function tryPlace(
  ctx: Context,
  db: Database,
  place: Place,
): Promise<Outcome> {
  const answer = await ask(ctx, db, place.ask);
  if (rows(answer) > 0)
    return brokeIn(`Anyone can ${place.open}.`, answer.repeat);
  if (answer.status === 404) return notTried(`there is no ${place.name}.`);
  if (!isOk(answer))
    return held(`The ${place.name} refused a stranger (${answer.status}).`);
  if (!Array.isArray(jsonOf(answer)))
    return notTried(`${db.url.host} did not answer like a Supabase database.`);
  const as = await insider(ctx, db);
  if (as && rows(await ask(ctx, db, { ...place.ask, as })) > 0)
    return held(
      `The ${place.name} showed account A its rows and a stranger none.`,
    );
  return unproven(
    `The ${place.name} gave a stranger nothing, but it may just be empty. Put something in it as account A and run this again.`,
    answer.repeat,
  );
}

async function tableNames(ctx: Context, db: Database): Promise<string[]> {
  const named = ctx.config.supabase?.tables;
  if (named?.length) return named;
  const list = jsonOf(await ask(ctx, db, { path: "/rest/v1/" })) as
    { definitions?: Record<string, unknown> } | undefined;
  const found = Object.keys(list?.definitions ?? {});
  if (found.length === 0)
    throw new CantTry(
      'the database does not list its tables to strangers, which is right. Name them under "supabase.tables" in stranger.json.',
    );
  return found;
}

export const openTables: Check = {
  id: "sec.db.open",
  title: "Database tables open to anyone",
  run: (ctx) =>
    attempt(async () => {
      const db = await findDatabase(ctx);
      const isPublic = ctx.config.supabase?.publicTables ?? [];
      const tables = (await tableNames(ctx, db)).filter(
        (t) => !isPublic.includes(t),
      );
      return forEachOf(tables, (table) =>
        tryPlace(ctx, db, {
          name: `table "${table}"`,
          ask: {
            path: `/rest/v1/${encodeURIComponent(table)}?select=*&limit=1`,
          },
          open: `read the table "${table}" with the key from the page (writing was not tried)`,
        }),
      );
    }),
};

async function bucketNames(ctx: Context, db: Database): Promise<string[]> {
  const named = ctx.config.supabase?.buckets;
  if (named?.length) return named;
  const answer = await ask(ctx, db, { path: "/storage/v1/bucket" });
  const list = isOk(answer) ? jsonOf(answer) : undefined;
  const found = Array.isArray(list)
    ? list.flatMap((b: { name?: string }) => b.name ?? [])
    : [];
  if (found.length === 0)
    throw new CantTry(
      'no storage bucket is named. If the project stores files, name them under "supabase.buckets" in stranger.json.',
    );
  return found;
}

export const openStorage: Check = {
  id: "sec.storage.open",
  title: "Stored files open to anyone",
  run: (ctx) =>
    attempt(async () => {
      const db = await findDatabase(ctx);
      const isPublic = ctx.config.supabase?.publicBuckets ?? [];
      const buckets = (await bucketNames(ctx, db)).filter(
        (b) => !isPublic.includes(b),
      );
      return forEachOf(buckets, (bucket) =>
        tryPlace(ctx, db, {
          name: `bucket "${bucket}"`,
          ask: {
            path: `/storage/v1/object/list/${encodeURIComponent(bucket)}`,
            body: '{"prefix":"","limit":1}',
          },
          open: `list the files in the bucket "${bucket}"`,
        }),
      );
    }),
};
