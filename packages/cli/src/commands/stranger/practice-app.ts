// A tiny web app for the tests: with every hole the stranger looks for, or with each closed.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

import { LOGIN_PAGE, page } from "./practice-pages.js";

export const PRACTICE_ENV = {
  STRANGER_A_EMAIL: "ada@example.test",
  STRANGER_A_PASSWORD: "ada-password",
  STRANGER_B_EMAIL: "ben@example.test",
  STRANGER_B_PASSWORD: "ben-password",
  PRACTICE_WEBHOOK_SECRET: "aaaa-bbbb-aaaa",
  PRACTICE_PUBLIC_KEY: "cccc-dddd-cccc",
};

const USERS = [
  {
    email: PRACTICE_ENV.STRANGER_A_EMAIL,
    password: PRACTICE_ENV.STRANGER_A_PASSWORD,
  },
  {
    email: PRACTICE_ENV.STRANGER_B_EMAIL,
    password: PRACTICE_ENV.STRANGER_B_PASSWORD,
  },
];

// Put together here so that no secret scan takes it for a real key.
const FAKE_KEY = ["sk", "live", "x".repeat(24)].join("_");
const FAKE_HASH = `$2b$10$${"a".repeat(53)}`;

const LIMIT = 8;
const FIRESTORE = "/v1/projects/demo-practice/databases/(default)/documents";

interface Ctx {
  req: IncomingMessage;
  res: ServerResponse;
  body: string;
  user: string | undefined;
}

type Handler = (c: Ctx) => void;

function send(
  { res }: Ctx,
  status: number,
  body: string | object,
  headers: Record<string, string> = {},
): void {
  const json = typeof body !== "string";
  res.writeHead(status, {
    "content-type": json ? "application/json" : "text/html",
    ...headers,
  });
  res.end(json ? JSON.stringify(body) : body);
}

function fieldsOf({ body, req }: Ctx): Record<string, string> {
  const form = req.headers["content-type"]?.includes("x-www-form-urlencoded");
  return form
    ? (Object.fromEntries(new URLSearchParams(body)) as Record<string, string>)
    : (JSON.parse(body) as Record<string, string>);
}

/** What both apps are about: a note of Ada's, an order of hers and who is signed in. */
const freshState = () => ({
  note: "Ada's shopping list",
  order: { item: "Blue lamp", status: "open", credits: 0 },
  sessions: new Map<string, string>(),
  events: new Set<string>(),
  wrongPasswords: 0,
  wrongCodes: 0,
  signUps: 0,
  messages: 0,
  chats: 0,
});
type State = ReturnType<typeof freshState>;

function pay(state: State): void {
  state.order.status = "paid";
  state.order.credits += 100;
}

const sessionIdOf = (req: IncomingMessage): string =>
  /sid=([^;]+)/.exec(req.headers.cookie ?? "")?.[1] ?? "";

function signIn(state: State, c: Ctx, attributes: string): boolean {
  const { email, password } = fieldsOf(c);
  const user = USERS.find((u) => u.email === email && u.password === password);
  if (!user) return false;
  const id = randomUUID();
  state.sessions.set(id, user.email);
  send(
    c,
    200,
    { ok: true },
    { "set-cookie": `sid=${id}; Path=/${attributes}` },
  );
  return true;
}

function openRoutes(state: State): Record<string, Handler> {
  const cached = { "cache-control": "public, max-age=600" };
  return {
    "GET /": (c) => send(c, 200, page("open")),
    "GET /trap": (c) => send(c, 200, page("trap")),
    "GET /login": (c) => send(c, 200, LOGIN_PAGE.open),
    "GET /.env": (c) => send(c, 200, "DATABASE_URL=postgres-somewhere\n"),
    "GET /assets/app.js": (c) =>
      send(c, 200, `const key="${FAKE_KEY}";\n//# sourceMappingURL=app.js.map`),
    "GET /assets/app.js.map": (c) =>
      send(c, 200, { version: 3, sources: ["src/app.ts"], mappings: "AAAA" }),
    "GET /debug": (c) => send(c, 200, { env: { NODE_ENV: "production" } }),
    "POST /api/login": (c) =>
      void (signIn(state, c, "") || send(c, 401, { error: "Wrong password" })),
    "POST /api/logout": (c) => send(c, 200, { ok: true }),
    "GET /api/account": (c) =>
      send(
        c,
        200,
        { name: "Ada Lovelace", city: "London", passwordHash: FAKE_HASH },
        cached,
      ),
    "GET /api/notes/1": (c) =>
      send(c, 200, { id: 1, text: state.note }, cached),
    "POST /api/notes/1": (c) => {
      state.note = fieldsOf(c)["text"] ?? "";
      send(c, 200, { ok: true });
    },
    "GET /api/admin/users": (c) =>
      send(c, 200, { users: USERS.map((u) => u.email) }),
    "GET /api/orders/1": (c) => send(c, 200, state.order),
    "POST /api/webhooks/stripe": (c) => {
      pay(state);
      send(c, 200, { received: true });
    },
    "GET /rest/v1/orders": (c) => send(c, 200, [state.order]),
    "POST /storage/v1/object/list/receipts": (c) =>
      send(c, 200, [{ name: "ada.pdf" }]),
    [`GET ${FIRESTORE}/orders`]: (c) =>
      send(c, 200, { documents: [{ name: "orders/1", fields: {} }] }),
    "GET /orders.json": (c) => send(c, 200, { "order-1": true }),
    "GET /v0/b/demo-practice.appspot.com/o": (c) =>
      send(c, 200, { prefixes: [], items: [{ name: "ada.pdf" }] }),
    "POST /api/send-code": (c) => send(c, 200, { ok: true }),
    "POST /api/verify-code": (c) => send(c, 400, { error: "Wrong code" }),
    "POST /api/sign-up": (c) => send(c, 201, { ok: true }),
    "POST /api/forgot-password": (c) => send(c, 200, { ok: true }),
    "POST /api/chat": (c) => send(c, 200, { reply: "hello" }),
  };
}

function isSigned(c: Ctx): boolean {
  const header = String(c.req.headers["stripe-signature"] ?? "");
  const time = /t=(\d+)/.exec(header)?.[1] ?? "";
  const given = Buffer.from(/v1=(\w+)/.exec(header)?.[1] ?? "");
  const wanted = Buffer.from(
    createHmac("sha256", PRACTICE_ENV.PRACTICE_WEBHOOK_SECRET)
      .update(`${time}.${c.body}`)
      .digest("hex"),
  );
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

function closedRoutes(state: State): Record<string, Handler> {
  const ada = PRACTICE_ENV.STRANGER_A_EMAIL;
  const mine = { "cache-control": "private, no-store" };
  const onlyAda =
    (body: () => object): Handler =>
    (c) =>
      !c.user
        ? send(c, 401, { error: "Sign in first" })
        : c.user === ada
          ? send(c, 200, body(), mine)
          : send(c, 404, { error: "Not found" });
  return {
    "GET /": (c) => send(c, 200, page("closed")),
    "GET /trap": (c) => send(c, 200, page("closed")),
    "GET /login": (c) => send(c, 200, LOGIN_PAGE.closed),
    "GET /assets/app.js": (c) => send(c, 200, "document.title = 'Practice';"),
    "POST /api/login": (c) => {
      if (state.wrongPasswords >= LIMIT)
        return send(c, 429, { error: "Too many tries" });
      if (signIn(state, c, "; HttpOnly; SameSite=Lax")) return;
      state.wrongPasswords += 1;
      send(c, 401, { error: "Wrong email or password" });
    },
    "POST /api/logout": (c) => {
      state.sessions.delete(sessionIdOf(c.req));
      send(c, 200, { ok: true });
    },
    "GET /api/account": onlyAda(() => ({
      name: "Ada Lovelace",
      city: "London",
    })),
    "GET /api/notes/1": onlyAda(() => ({ id: 1, text: state.note })),
    "POST /api/notes/1": (c) => {
      if (c.user !== ada) return send(c, 404, { error: "Not found" });
      state.note = fieldsOf(c)["text"] ?? "";
      send(c, 200, { ok: true });
    },
    "GET /api/admin/users": (c) => send(c, 403, { error: "Admins only" }),
    "GET /api/orders/1": onlyAda(() => state.order),
    "POST /api/webhooks/stripe": (c) => {
      if (!isSigned(c)) return send(c, 400, { error: "Bad signature" });
      const { id = "" } = fieldsOf(c);
      if (!state.events.has(id)) pay(state);
      state.events.add(id);
      send(c, 200, { received: true });
    },
    "GET /rest/v1/orders": (c) =>
      send(c, 401, { message: "permission denied" }),
    "POST /storage/v1/object/list/receipts": (c) =>
      send(c, 403, { message: "permission denied" }),
    [`GET ${FIRESTORE}/orders`]: (c) =>
      send(c, 403, { error: { code: 403, status: "PERMISSION_DENIED" } }),
    "GET /orders.json": (c) => send(c, 401, { error: "Permission denied" }),
    "GET /v0/b/demo-practice.appspot.com/o": (c) =>
      send(c, 403, { error: { code: 403, message: "Permission denied." } }),
    "POST /api/send-code": (c) => send(c, 200, { ok: true }),
    "POST /api/verify-code": (c) => {
      state.wrongCodes += 1;
      send(c, 400, {
        error:
          state.wrongCodes > LIMIT ? "This code has expired" : "Wrong code",
      });
    },
    "POST /api/sign-up": (c) => {
      state.signUps += 1;
      if (state.signUps > LIMIT) return send(c, 429, { error: "Slow down" });
      send(c, 201, { ok: true });
    },
    "POST /api/forgot-password": (c) => {
      state.messages += 1;
      if (state.messages > LIMIT) return send(c, 429, { error: "Slow down" });
      send(c, 200, { ok: true });
    },
    "POST /api/chat": (c) => {
      if (!c.user) return send(c, 401, { error: "Sign in first" });
      state.chats += 1;
      if (state.chats > LIMIT) return send(c, 429, { error: "Slow down" });
      send(c, 200, { reply: "hello" });
    },
  };
}

const CLOSED_HEADERS = {
  "content-security-policy":
    "default-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
};

async function bodyOf(req: IncomingMessage): Promise<string> {
  let body = "";
  for await (const part of req) body += String(part);
  return body;
}

export type PracticeKind = "open" | "closed" | "one page for everything";

function handlerFor(kind: PracticeKind) {
  const state = freshState();
  const routes = kind === "open" ? openRoutes(state) : closedRoutes(state);
  return async (req: IncomingMessage, res: ServerResponse) => {
    const c: Ctx = {
      req,
      res,
      body: await bodyOf(req),
      user: state.sessions.get(sessionIdOf(req)),
    };
    if (kind === "one page for everything") return send(c, 200, page("closed"));
    const headers =
      kind === "closed"
        ? CLOSED_HEADERS
        : req.headers.origin
          ? {
              "access-control-allow-origin": req.headers.origin,
              "access-control-allow-credentials": "true",
            }
          : {};
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    try {
      const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
      const route = routes[`${req.method} ${path}`];
      if (route) route(c);
      else send(c, 404, { error: "Not found" });
    } catch (e) {
      send(c, 500, kind === "open" ? String((e as Error).stack) : "Sorry");
    }
  };
}

export async function startPracticeApp(
  kind: PracticeKind,
): Promise<{ url: string; stop(): Promise<void> }> {
  const handle = handlerFor(kind);
  const server: Server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

/** Google's own variables for its emulators: the practice app answers in their place. */
export const emulatorEnv = (url: string): string =>
  ["FIRESTORE", "FIREBASE_DATABASE", "FIREBASE_STORAGE"]
    .map((name) => `${name}_EMULATOR_HOST=${new URL(url).host}\n`)
    .join("");

/** The stranger.json both apps are tested with. */
export const practiceConfig = (url: string) => ({
  url,
  accounts: {
    a: {
      signIn: {
        request: "POST /api/login",
        json: {
          email: "$STRANGER_A_EMAIL",
          password: "$STRANGER_A_PASSWORD",
        },
      },
    },
    b: {
      signIn: {
        request: "POST /api/login",
        json: {
          email: "$STRANGER_B_EMAIL",
          password: "$STRANGER_B_PASSWORD",
        },
      },
    },
  },
  signOut: { request: "POST /api/logout" },
  private: ["/api/account"],
  records: [
    {
      read: "/api/notes/1",
      change: { request: "POST /api/notes/1", json: { text: "$UNIQUE" } },
    },
  ],
  admin: ["/api/admin/users"],
  payments: [
    {
      request: "POST /api/webhooks/stripe",
      json: { id: "evt_$UNIQUE", type: "checkout.session.completed" },
      secret: "$PRACTICE_WEBHOOK_SECRET",
      paid: { read: "/api/orders/1", shows: '"status":"paid"' },
    },
  ],
  supabase: {
    url,
    key: "$PRACTICE_PUBLIC_KEY",
    tables: ["orders"],
    buckets: ["receipts"],
  },
  firebase: {
    projectId: "demo-practice",
    databaseURL: "https://demo-practice-default-rtdb.firebaseio.com",
    collections: ["orders"],
    paths: ["/orders"],
    buckets: ["demo-practice.appspot.com"],
  },
  codes: [
    {
      request: "POST /api/verify-code",
      json: { email: "$STRANGER_A_EMAIL", code: "123456" },
      askFirst: {
        request: "POST /api/send-code",
        json: { email: "$STRANGER_A_EMAIL" },
      },
    },
  ],
  signUp: {
    request: "POST /api/sign-up",
    json: { email: "me+$UNIQUE@example.test" },
  },
  messages: [
    {
      request: "POST /api/forgot-password",
      json: { email: "$STRANGER_A_EMAIL" },
    },
  ],
  ai: { request: "POST /api/chat", json: { message: "hi" } },
  pages: ["/", "/trap"],
  keyboardPath: [
    { open: "/login" },
    { to: "Email", type: "$STRANGER_A_EMAIL" },
    { to: "Password", type: "$STRANGER_A_PASSWORD" },
    { to: "Sign in", press: "Enter" },
    { see: "Welcome back" },
  ],
});
