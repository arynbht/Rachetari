import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  type FirebaseData,
  findFirebaseData,
  findRoutes,
  findTables,
  type Route,
} from "./routes.js";

interface Project {
  deps: ReadonlySet<string>;
  scripts: Record<string, string>;
  tool: "npm" | "pnpm" | "yarn" | "bun";
  /** Names only: the values in .env files are never read into stranger.json. */
  envNames: string[];
  routes: Route[];
  tables: string[];
  firebase: FirebaseData;
}

function readProject(dir: string): Project {
  let pkg: {
    dependencies?: object;
    devDependencies?: object;
    scripts?: Record<string, string>;
  } = {};
  try {
    pkg = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf8"),
    ) as typeof pkg;
  } catch {
    // Not a Node project, or none yet: the example still says what to fill in.
  }
  const names = existsSync(dir) ? readdirSync(dir) : [];
  const envNames = names
    .filter((n) => n.startsWith(".env"))
    .flatMap((n) => [
      ...readFileSync(join(dir, n), "utf8").matchAll(/^([A-Z][A-Z0-9_]*)=/gm),
    ])
    .map((m) => m[1] ?? "");
  return {
    deps: new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })),
    scripts: pkg.scripts ?? {},
    tool: names.includes("pnpm-lock.yaml")
      ? "pnpm"
      : names.includes("yarn.lock")
        ? "yarn"
        : names.includes("bun.lock") || names.includes("bun.lockb")
          ? "bun"
          : "npm",
    envNames,
    routes: findRoutes(dir),
    tables: findTables(dir),
    firebase: findFirebaseData(dir),
  };
}

/** The built app where there is one: a development server hides and shows other things. */
function startOf(p: Project): { command: string; port: number } | undefined {
  const last = ["start", "preview", "dev"].find((s) => p.scripts[s]);
  if (!last) return undefined;
  const build = last !== "dev" && p.scripts["build"];
  const command = `${build ? `${p.tool} run build && ` : ""}${p.tool} run ${last}`;
  const vite = p.deps.has("vite");
  const said = /(?:--port|-p)[ =](\d{4,5})/.exec(p.scripts[last] ?? "")?.[1];
  const usual = !vite ? 3000 : last === "preview" ? 4173 : 5173;
  return { command, port: Number(said ?? usual) };
}

const changing = (r: Route): boolean => /\[/.test(r.path);
const WEBHOOK = /webhook/i;
const ADMIN = /(^|\/)admin/i;
const SIGN_IN = /(log-?in|sign-?in)$/i;
const SIGN_OUT = /(log-?out|sign-?out)$/i;
const AI = /\/(ai|chat|generate|completion|complete|assistant)(\/|$)/i;
const SIGN_UP = /(sign-?up|register)$/i;
const CODES =
  /(^|\/)((verify|confirm)[\w-]*|otp|2fa|mfa|totp|reset-password)$/i;
const MESSAGES =
  /(^|\/)((re)?send-[\w-]*(code|otp|link|e?mail|sms|text|invite)|request-[\w-]*(reset|code|link)|forgot[\w-]*|magic[\w-]*|password-reset|invite|contact)$/i;
const PUBLIC_API = /\/(auth|health|status|public|og|cron)(\/|$)/i;

const filled = (path: string): string =>
  path.replace(/\[+(?:\.\.\.)?(\w+)\]+/g, "<$1 of something account A owns>");

const firebaseName = (p: Project, end: string): string | undefined =>
  p.envNames.find((n) => n.endsWith(`FIREBASE_${end}`));

const accountVars = (who: "A" | "B") => ({
  email: `$STRANGER_${who}_EMAIL`,
  password: `$STRANGER_${who}_PASSWORD`,
});

/** Google's own sign-in, with the header its key may be limited to. */
const firebaseSignIn = (key: string, url: string, vars: object) => ({
  request:
    "POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword",
  headers: { "x-goog-api-key": `$${key}`, referer: `${url}/` },
  json: { ...vars, returnSecureToken: true },
});

function signInOf(p: Project, who: "A" | "B", url: string): object {
  const vars = accountVars(who);
  if (p.deps.has("better-auth"))
    return { request: "POST /api/auth/sign-in/email", json: vars };
  const api = p.routes.find((r) => r.kind === "api" && SIGN_IN.test(r.path));
  if (api) return { request: `POST ${api.path}`, json: vars };
  const key = firebaseName(p, "API_KEY");
  if (key) return firebaseSignIn(key, url, vars);
  const page = p.routes.find((r) => r.kind === "page" && SIGN_IN.test(r.path));
  return {
    page: page?.path ?? "/login",
    fields: { Email: vars.email, Password: vars.password },
    button: "Sign in",
  };
}

function signOutOf(p: Project): string {
  const api = p.routes.find((r) => r.kind === "api" && SIGN_OUT.test(r.path));
  return p.deps.has("better-auth")
    ? "POST /api/auth/sign-out"
    : `POST ${api?.path ?? "<the address that signs out, such as /api/logout>"}`;
}

const STRIPE_EVENT = {
  id: "evt_$UNIQUE",
  type: "checkout.session.completed",
  data: {
    object: {
      id: "cs_test_$UNIQUE",
      payment_status: "paid",
      metadata: { orderId: "<id of an unpaid test order of account A>" },
    },
  },
};

function paymentsOf(p: Project): object {
  const hook = p.routes.find((r) => r.kind === "api" && WEBHOOK.test(r.path));
  if (!hook) return {};
  const secret = p.envNames.find((n) => /WEBHOOK.*SECRET/.test(n));
  return {
    "// payments":
      'A fake "payment succeeded" is sent here. Use a new unpaid test order each time. "paid" is where its state can be read, and the words that show up once it is paid.',
    payments: [
      {
        request: `POST ${hook.path}`,
        json: STRIPE_EVENT,
        ...(secret ? { secret: `$${secret}` } : {}),
        paid: {
          read: "<the address of that order>",
          shows: "<words only a paid order has>",
        },
      },
    ],
  };
}

function supabaseOf(p: Project): object {
  const url = p.envNames.find((n) => /SUPABASE_URL$/.test(n));
  const key = p.envNames.find((n) => /SUPABASE.*(ANON|PUBLISHABLE)/.test(n));
  if (!url || !key) return {};
  return {
    "// supabase":
      "Tables and buckets are read with the public key, as anyone can. List the ones meant for everyone under publicTables and publicBuckets.",
    supabase: {
      url: `$${url}`,
      key: `$${key}`,
      tables: p.tables,
      publicTables: [],
      buckets: [],
      publicBuckets: [],
    },
  };
}

function firebaseOf(p: Project): object {
  const id = firebaseName(p, "PROJECT_ID");
  if (!id) return {};
  const databaseURL = firebaseName(p, "DATABASE_URL");
  const bucket = firebaseName(p, "STORAGE_BUCKET");
  return {
    "// firebase":
      "Firestore collections, parts of the Realtime Database and storage buckets are read as anyone can. List the ones meant for everyone under publicCollections, publicPaths and publicBuckets. The emulator is read instead when its own variable is set, such as FIRESTORE_EMULATOR_HOST.",
    firebase: {
      projectId: `$${id}`,
      collections: p.firebase.collections,
      publicCollections: [],
      ...(databaseURL
        ? {
            databaseURL: `$${databaseURL}`,
            paths: p.firebase.paths,
            publicPaths: [],
          }
        : {}),
      buckets: bucket ? [`$${bucket}`] : [],
      publicBuckets: [],
    },
  };
}

/** Read straight from Firestore, where an app without a server of its own keeps things. */
const firestoreRecord = (p: Project): { read: string }[] =>
  p.firebase.collections.slice(0, 1).map((name) => ({
    read: `https://firestore.googleapis.com/v1/projects/<project id>/databases/(default)/documents/${name}/<id of something account A owns>`,
  }));

function limitsOf(p: Project): object {
  const api = (shape: RegExp) =>
    p.routes
      .filter((r) => r.kind === "api" && shape.test(r.path))
      .map((r) => `POST ${filled(r.path)}`);
  const codes = api(CODES);
  const messages = api(MESSAGES);
  const signUp = p.deps.has("better-auth")
    ? "POST /api/auth/sign-up/email"
    : api(SIGN_UP)[0];
  return {
    ...(codes.length > 0
      ? {
          "// codes":
            'Sent 30 made-up codes; what you write as the code only shows its length and signs. Add "askFirst", the request that sends a code to an address of yours: without it a missing limit stays unproven.',
          codes: codes.map((request) => ({
            request,
            json: { email: "$STRANGER_A_EMAIL", code: "123456" },
          })),
        }
      : {}),
    ...(signUp
      ? {
          "// signUp":
            "Sent up to 10 times, and leaves up to 10 accounts behind. $UNIQUE is a new word each time; after a plus the mail still comes to you.",
          signUp: {
            request: signUp,
            json: {
              name: "Stranger test",
              email: "<you>+$UNIQUE@<your mail domain>",
              password: "$STRANGER_A_PASSWORD",
            },
          },
        }
      : {}),
    ...(messages.length > 0
      ? {
          "// messages":
            "Each is sent up to 10 times, and every one can be a real email or text that you pay for. Only write an address or number of your own.",
          messages: messages.map((request) => ({
            request,
            json: { email: "<an address of your own>" },
          })),
        }
      : {}),
  };
}

function aiOf(p: Project): object {
  const ai = p.routes.find((r) => r.kind === "api" && AI.test(r.path));
  return ai
    ? {
        "// ai":
          "Asked at most 30 times in a row, to see whether there is a limit. If there is none, that costs up to 30 answers.",
        ai: { request: `POST ${ai.path}`, json: { message: "hi" } },
      }
    : {};
}

/** A stranger.json for this project: what its files say, and `<...>` where only you know. */
export function exampleConfig(dir: string, url?: string): string {
  const p = readProject(dir);
  const start = startOf(p);
  const base = url ?? `http://localhost:${start?.port ?? 3000}`;
  const of = (kind: Route["kind"], keep: (r: Route) => boolean) =>
    p.routes.filter((r) => r.kind === kind && keep(r)).map((r) => r.path);
  const special = (r: Route) =>
    [
      WEBHOOK,
      ADMIN,
      SIGN_IN,
      SIGN_OUT,
      SIGN_UP,
      CODES,
      MESSAGES,
      AI,
      PUBLIC_API,
    ].some((s) => s.test(r.path));
  const inFirestore = firestoreRecord(p);
  const records = of("api", (r) => changing(r) && !special(r)).map(filled);
  const pages = of("page", (r) => !changing(r)).slice(0, 12);
  const admin = p.routes
    .filter((r) => ADMIN.test(r.path) && !changing(r))
    .map((r) => r.path);
  const example = {
    "// how to fill this in":
      'Replace every <...>, or delete the part: what is missing is reported as "not tried". Lines starting with // are notes. Never write a password or key here, only the NAME of an environment variable, like "$STRANGER_A_PASSWORD"; names are also looked up in .env.local and .env.',
    url: base,
    ...(start ? { start: { command: start.command, ready: "/" } } : {}),
    "// accounts":
      "Two ordinary test accounts, made for this and not admins. A owns the records below; B tries to get at them.",
    accounts: {
      a: { signIn: signInOf(p, "A", base) },
      b: { signIn: signInOf(p, "B", base) },
    },
    signOut: { request: signOutOf(p) },
    "// private": "Addresses that only answer someone who signed in.",
    private: of("api", (r) => !changing(r) && !special(r)).slice(0, 12),
    "// records":
      'Addresses of something account A owns. "change" is tried by account B and by nobody, and really changes the record if the app lets it: use a test record.',
    records: [
      ...(records.length > 0 || inFirestore.length > 0
        ? records.slice(0, 8)
        : ["<the address of something account A owns, such as /api/notes/12>"]
      ).map((read, i) =>
        i > 0
          ? { read }
          : {
              read,
              change: {
                request: `PATCH ${read}`,
                json: { "<a text field>": "$UNIQUE" },
              },
            },
      ),
      ...inFirestore,
    ],
    ...(admin.length > 0 ? { admin } : {}),
    ...paymentsOf(p),
    ...supabaseOf(p),
    ...firebaseOf(p),
    ...limitsOf(p),
    ...aiOf(p),
    "// pages":
      'Walked with the Tab key alone. For a page that needs signing in, write { "page": "/notes", "as": "a" }.',
    pages: pages.length > 0 ? pages : ["/"],
    "// keyboardPath":
      "One thing people come to do, done by keyboard alone. This is only the start of one: go on to your app's main task.",
    keyboardPath: [{ open: "/" }, { see: "<words on your first page>" }],
  };
  return `${JSON.stringify(example, null, 2)}\n`;
}
