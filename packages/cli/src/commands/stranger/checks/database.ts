import { isOk, jsonOf } from "../answers.js";
import type { Answer, Visitor } from "../client.js";
import { fillIn, type Firebase } from "../config.js";
import type { Context } from "../context.js";
import { attempt, CantTry, forEachOf, type Outcome } from "../outcome.js";
import type { Check } from "./check.js";
import { findFirebase, openBuckets, openCollections } from "./firebase.js";
import { type Place, tryPlace } from "./open-place.js";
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
async function findSupabase(ctx: Context): Promise<Database | undefined> {
  if (ctx.config.supabase) {
    const named = ctx.section("supabase");
    const { url, key } = fillIn({ url: named.url, key: named.key }, ctx.env);
    return { url: new URL(url), key, shownKey: named.key };
  }
  if (ctx.config.firebase) return undefined;
  const { pages, scripts } = await servedScripts(ctx);
  const text = [...pages, ...scripts].map((f) => f.body).join("\n");
  const url = SUPABASE_URL.exec(text)?.[0];
  const key = PUBLIC_KEY.exec(text)?.[0];
  if (!url || !key) return undefined;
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

const rows = (a: Answer): number | undefined => {
  const list = jsonOf(a);
  return Array.isArray(list) ? list.length : undefined;
};

/** A signed-in account the database itself knows, to tell "empty" from "hidden". */
async function insider(
  ctx: Context,
  db: Database,
): Promise<Visitor | undefined> {
  const a = await ctx.accountIfAny();
  return a?.token && a.headersFor(db.url)["authorization"] ? a : undefined;
}

const placeIn = (
  ctx: Context,
  db: Database,
  { path, body, ...named }: Pick<Place, "name" | "open"> & Ask,
): Place => ({
  ...named,
  kind: "a Supabase database",
  ask: (as) => ask(ctx, db, { path, ...(body ? { body } : {}), as }),
  refused: (a) => !isOk(a),
  shown: rows,
  insider: () => insider(ctx, db),
});

/** Runs a check on each database the project has: Supabase, Firebase or both. */
const onEachDatabase = (
  ctx: Context,
  onSupabase: (db: Database) => Promise<Outcome[]>,
  onFirebase: (ctx: Context, fb: Firebase) => Promise<Outcome[]>,
): Promise<Outcome[]> =>
  attempt(async () => {
    const [db, fb] = [await findSupabase(ctx), await findFirebase(ctx)];
    if (!db && !fb)
      throw new CantTry(
        'stranger.json has no "supabase" or "firebase", and the pages name neither. Other databases are not looked at.',
      );
    return [
      ...(db ? await attempt(() => onSupabase(db)) : []),
      ...(fb ? await attempt(() => onFirebase(ctx, fb)) : []),
    ];
  });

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
    onEachDatabase(
      ctx,
      async (db) => {
        const isPublic = ctx.config.supabase?.publicTables ?? [];
        const tables = (await tableNames(ctx, db)).filter(
          (t) => !isPublic.includes(t),
        );
        return forEachOf(tables, (table) =>
          tryPlace(
            placeIn(ctx, db, {
              name: `table "${table}"`,
              path: `/rest/v1/${encodeURIComponent(table)}?select=*&limit=1`,
              open: `read the table "${table}" with the key from the page (writing was not tried)`,
            }),
          ),
        );
      },
      openCollections,
    ),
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
    onEachDatabase(
      ctx,
      async (db) => {
        const isPublic = ctx.config.supabase?.publicBuckets ?? [];
        const buckets = (await bucketNames(ctx, db)).filter(
          (b) => !isPublic.includes(b),
        );
        return forEachOf(buckets, (bucket) =>
          tryPlace(
            placeIn(ctx, db, {
              name: `bucket "${bucket}"`,
              path: `/storage/v1/object/list/${encodeURIComponent(bucket)}`,
              body: '{"prefix":"","limit":1}',
              open: `list the files in the bucket "${bucket}"`,
            }),
          ),
        );
      },
      openBuckets,
    ),
};
