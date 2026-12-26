import { jsonOf } from "../answers.js";
import type { Answer, Visitor } from "../client.js";
import { fillIn, type Firebase } from "../config.js";
import type { Context } from "../context.js";
import { forEachOf, notTried, type Outcome } from "../outcome.js";
import { projectOfToken } from "../session.js";
import { type Place, tryPlace } from "./open-place.js";
import { servedScripts } from "./served-scripts.js";

const WEB_CONFIG = /\{[^{}]*\bprojectId\b[^{}]*\}/g;

const field = (config: string, name: string): string | undefined =>
  new RegExp(`\\b${name}["']?\\s*:\\s*["'\`]([^"'\`]+)`).exec(config)?.[1];

/** The config every visitor's browser gets. Others say `projectId` too: Google's keys start with AIza. */
function webConfigIn(text: string): Firebase | undefined {
  const config = (text.match(WEB_CONFIG) ?? []).find((c) => c.includes("AIza"));
  const projectId = config && field(config, "projectId");
  if (!projectId) return undefined;
  const databaseURL = field(config, "databaseURL");
  const bucket = field(config, "storageBucket");
  return {
    projectId,
    ...(databaseURL ? { databaseURL } : {}),
    ...(bucket ? { buckets: [bucket] } : {}),
  };
}

/** From stranger.json, or read out of the site's own scripts, as a stranger would. */
export async function findFirebase(
  ctx: Context,
): Promise<Firebase | undefined> {
  if (ctx.config.firebase) return fillIn(ctx.section("firebase"), ctx.env);
  if (ctx.config.supabase) return undefined;
  const { pages, scripts } = await servedScripts(ctx);
  return webConfigIn([...pages, ...scripts].map((f) => f.body).join("\n"));
}

/** Google's own address, or the emulator's when its variable is set. */
const serviceAt = (ctx: Context, emulator: string, address: string): string =>
  ctx.env[emulator] ? `http://${ctx.env[emulator]}` : address;

/** Rules answer 401 or 403. So do a blocked key and a service that is off, with a reason. */
const refusedByRules = (a: Answer): boolean =>
  [401, 403].includes(a.status) && !/"reason":\s*"[A-Z_]+"/.test(a.body);

const listed = (a: Answer, ...names: string[]): number | undefined => {
  const json = jsonOf(a) as Record<string, unknown> | null | undefined;
  if (typeof json !== "object" || json === null || Array.isArray(json))
    return undefined;
  return names.reduce((sum, name) => {
    const list = json[name];
    return sum + (Array.isArray(list) ? list.length : 0);
  }, 0);
};

/** Firebase as anyone can reach it: what its rules allow needs no key. */
const placeIn = (
  ctx: Context,
  fb: Firebase,
  place: Omit<Place, "kind" | "refused" | "insider">,
): Place => ({
  ...place,
  kind: "Firebase",
  refused: refusedByRules,
  insider: async () => {
    const a = await ctx.accountIfAny();
    return projectOfToken(a?.token) === fb.projectId ? a : undefined;
  },
});

const segments = (path: string): string =>
  path.split("/").filter(Boolean).map(encodeURIComponent).join("/");

function collection(ctx: Context, fb: Firebase, name: string): Place {
  const base = serviceAt(
    ctx,
    "FIRESTORE_EMULATOR_HOST",
    "https://firestore.googleapis.com",
  );
  const url = new URL(
    `/v1/projects/${fb.projectId}/databases/(default)/documents/${segments(name)}?pageSize=1`,
    base,
  );
  return placeIn(ctx, fb, {
    name: `collection "${name}"`,
    open: `read the Firestore collection "${name}" (writing was not tried)`,
    ask: (as) => ctx.client.send({ url, as }),
    shown: (a) => listed(a, "documents"),
  });
}

type SignedIn = Visitor & { token?: string | undefined };

/** The emulator holds every database at one address and tells them apart by `ns`. */
function databaseUrl(ctx: Context, address: string): URL {
  const url = new URL(address);
  const emulator = ctx.env["FIREBASE_DATABASE_EMULATOR_HOST"];
  return emulator
    ? new URL(
        `http://${emulator}/?ns=${url.searchParams.get("ns") ?? url.hostname.split(".")[0]}`,
      )
    : url;
}

function realtimePath(
  ctx: Context,
  fb: Firebase,
  address: string,
  path: string,
): Place {
  const url = databaseUrl(ctx, address);
  url.pathname = `/${segments(path)}.json`;
  url.searchParams.set("shallow", "true");
  // This database takes a person's token in the address only.
  const asked = (as?: SignedIn): URL => {
    const at = new URL(url);
    if (as?.token) at.searchParams.set("auth", as.token);
    return at;
  };
  return placeIn(ctx, fb, {
    name: `Realtime Database at "${path}"`,
    open: `read the Realtime Database at "${path}" (writing was not tried)`,
    ask: (as) => ctx.client.send({ url: asked(as) }),
    shown: (a) => {
      const json = jsonOf(a);
      if (json === undefined) return undefined;
      if (json === null) return 0;
      return typeof json === "object" ? Object.keys(json).length : 1;
    },
  });
}

function bucketPlace(ctx: Context, fb: Firebase, bucket: string): Place {
  const base = serviceAt(
    ctx,
    "FIREBASE_STORAGE_EMULATOR_HOST",
    "https://firebasestorage.googleapis.com",
  );
  const url = new URL(
    `/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
    base,
  );
  return placeIn(ctx, fb, {
    name: `bucket "${bucket}"`,
    open: `list the files in the bucket "${bucket}"`,
    // Google's own client names the token `Firebase` here, not `Bearer`.
    ask: (as?: SignedIn) =>
      ctx.client.send({
        url,
        ...(as?.token
          ? {
              headers: { authorization: `Firebase ${as.token}` },
              shownHeaders: { authorization: `Firebase <${as.label}'s token>` },
            }
          : {}),
      }),
    shown: (a) => listed(a, "items", "prefixes"),
  });
}

const notPublic = (names: string[] = [], open: string[] = []): string[] =>
  names.filter((name) => !open.includes(name));

export async function openCollections(
  ctx: Context,
  fb: Firebase,
): Promise<Outcome[]> {
  const { databaseURL, paths = [] } = fb;
  return [
    ...(fb.collections?.length
      ? await forEachOf(
          notPublic(fb.collections, fb.publicCollections),
          (name) => tryPlace(collection(ctx, fb, name)),
        )
      : [
          notTried(
            'Firestore never tells strangers which collections it has. If the project uses it, name them under "firebase.collections" in stranger.json.',
          ),
        ]),
    ...(databaseURL
      ? await forEachOf(
          notPublic(paths.length > 0 ? paths : ["/"], fb.publicPaths),
          (path) => tryPlace(realtimePath(ctx, fb, databaseURL, path)),
        )
      : []),
    ...(databaseURL && paths.length === 0
      ? [
          notTried(
            'below the top of the Realtime Database, which can be open when the top is closed. Name its parts under "firebase.paths" in stranger.json.',
          ),
        ]
      : []),
  ];
}

export async function openBuckets(
  ctx: Context,
  fb: Firebase,
): Promise<Outcome[]> {
  return fb.buckets?.length
    ? forEachOf(notPublic(fb.buckets, fb.publicBuckets), (bucket) =>
        tryPlace(bucketPlace(ctx, fb, bucket)),
      )
    : [
        notTried(
          'no storage bucket is named. If the project stores files, name them under "firebase.buckets" in stranger.json.',
        ),
      ];
}
