import { isOk, jsonOf } from "../answers.js";
import type { Answer } from "../client.js";
import type { Context } from "../context.js";
import { attempt, brokeIn, held, notTried, type Outcome } from "../outcome.js";
import type { Check } from "./check.js";

const MOST = 40;
const IN_PAGE =
  /<(?:script|link)\b[^>]*?(?:src|href)=["']([^"']+\.m?js(?:\?[^"']*)?)["']/gi;
const IN_SCRIPT =
  /["'`](?:\.?\/)?((?:assets|static|_next\/static|chunks|js)\/[\w./-]+\.js)["'`]/g;

const inPage = (page: Answer): URL[] =>
  [...page.body.matchAll(IN_PAGE)].map((m) => new URL(m[1] ?? "", page.url));

/** `static/chunks/x.js` is said from `/_next/`; anything else from the site's root. */
const inScript = (script: Answer): URL[] =>
  [...script.body.matchAll(IN_SCRIPT)].map((m) => {
    const path = m[1] ?? "";
    const next = script.url.pathname.startsWith("/_next/");
    return new URL(
      `/${next && !path.startsWith("_next/") ? "_next/" : ""}${path}`,
      script.url,
    );
  });

export interface Served {
  pages: Answer[];
  scripts: Answer[];
  /** Said by a page but not read, and why; empty when everything was. */
  unread: Outcome[];
}

const served = new WeakMap<Context, Promise<Served>>();

/** The pages a stranger can open and the site's own scripts they load, read once a run. */
export function servedScripts(ctx: Context): Promise<Served> {
  const known = served.get(ctx) ?? collect(ctx);
  served.set(ctx, known);
  return known;
}

async function collect(ctx: Context): Promise<Served> {
  const pages = [ctx.home];
  for (const { page } of ctx.config.pages ?? [])
    if (page !== "/" && !page.includes("<"))
      pages.push(await ctx.client.open(ctx.at(page)));
  const queue = pages.flatMap(inPage);
  const named = new Set(queue.map((url) => url.pathname));
  const scripts: Answer[] = [];
  const seen = new Set<string>();
  const elsewhere = new Set<string>();
  const failed: string[] = [];
  for (let url = queue.shift(); url; url = queue.shift()) {
    if (url.host !== ctx.base.host) {
      elsewhere.add(url.host);
      continue;
    }
    if (seen.has(url.pathname)) continue;
    if (seen.size >= MOST) break;
    seen.add(url.pathname);
    const script = await ctx.client.open(url);
    if (!isOk(script) || /^\s*</.test(script.body)) {
      // A path found inside a script is a guess; one a page names is not.
      if (named.has(url.pathname)) failed.push(url.pathname);
      continue;
    }
    scripts.push(script);
    queue.push(...inScript(script));
  }
  return {
    pages,
    scripts,
    unread: [
      ...(failed.length > 0
        ? [notTried(`could not be read: ${failed.join(", ")}.`)]
        : []),
      ...(elsewhere.size > 0
        ? [notTried(`scripts from ${[...elsewhere].join(", ")} were not read.`)]
        : []),
    ],
  };
}

const SECRETS: ReadonlyArray<[kind: string, shape: RegExp]> = [
  ["a Stripe secret key", /\b[rs]k_(?:live|test)_[A-Za-z0-9]{10,}/],
  ["a webhook signing secret", /\bwhsec_[A-Za-z0-9+/=]{16,}/],
  ["a Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{16,}/],
  ["an Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["an OpenAI key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/],
  ["an AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36}|\bgithub_pat_\w{22,}/],
  ["a Slack token", /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ["a SendGrid key", /\bSG\.[\w-]{16,}\.[\w-]{16,}/],
  ["a Resend key", /\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{16,}/],
  [
    "a private key",
    /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*(?:\\n)?[A-Za-z0-9+/]/,
  ],
  [
    "a database address with its password",
    /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?):\/\/[^\s:@/"'`$]+:[^\s:@/"'`$]+@/,
  ],
];

const JWT = /\beyJ[\w-]{8,}\.(eyJ[\w-]{8,})\.[\w-]{8,}/g;

/** A Supabase service key is a JWT that says so; the public one looks the same otherwise. */
const hasServiceKey = (text: string): boolean =>
  [...text.matchAll(JWT)].some((m) =>
    Buffer.from(m[1] ?? "", "base64url")
      .toString()
      .includes("service_role"),
  );

export function secretsIn(text: string): string[] {
  return [
    ...SECRETS.filter(([, shape]) => shape.test(text)).map(([kind]) => kind),
    ...(hasServiceKey(text) ? ["a Supabase service key"] : []),
  ];
}

export const browserSecrets: Check = {
  id: "sec.secrets.browser",
  title: "Secret keys in what the browser gets",
  run: (ctx) =>
    attempt(async () => {
      const { pages, scripts, unread } = await servedScripts(ctx);
      const found = [...pages, ...scripts].flatMap((file) =>
        secretsIn(file.body).map((kind) =>
          brokeIn(
            `${file.url.pathname} holds ${kind}. Replace the key, then keep it on the server.`,
            file.repeat,
          ),
        ),
      );
      return found.length > 0
        ? found
        : [
            held(
              `No secret key found (pages read: ${pages.length}, scripts read: ${scripts.length}).`,
            ),
            ...unread,
          ];
    }),
};

function mapAddress(script: Answer): URL {
  const named = /\/\/[#@] sourceMappingURL=(\S+)\s*$/.exec(script.body)?.[1];
  return named && !named.startsWith("data:")
    ? new URL(named, script.url)
    : new URL(`${script.url.pathname}.map`, script.url);
}

const isMap = (a: Answer): boolean => {
  const map = jsonOf(a) as
    { mappings?: unknown; sources?: unknown } | undefined;
  return isOk(a) && !!map?.mappings && Array.isArray(map.sources);
};

export const sourceMaps: Check = {
  id: "sec.exposed.sourcemaps",
  title: "Original code left open",
  run: (ctx) =>
    attempt(async () => {
      if (ctx.devServer)
        return notTried(
          "this is the development server, which always shows its code. Build the app and start that one.",
        );
      const { scripts, unread } = await servedScripts(ctx);
      if (scripts.length === 0)
        return unread.length > 0 ? unread : held("The pages load no scripts.");
      const open: Outcome[] = [];
      for (const script of scripts) {
        const map = await ctx.client.open(mapAddress(script));
        if (isMap(map))
          open.push(
            brokeIn(
              `${map.url.pathname} gives anyone the original code.`,
              map.repeat,
            ),
          );
      }
      return open.length > 0
        ? open
        : [
            held(`No source map found (scripts looked at: ${scripts.length}).`),
            ...unread,
          ];
    }),
};
