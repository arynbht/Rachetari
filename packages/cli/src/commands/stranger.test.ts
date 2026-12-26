import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runStranger, type StrangerFlags } from "./stranger.js";
import { parseConfig } from "./stranger/config.js";
import { findBrowser } from "./stranger/keyboard/find-browser.js";
import type { Finding, Result } from "./stranger/outcome.js";
import {
  emulatorEnv,
  PRACTICE_ENV,
  practiceConfig,
  type PracticeKind,
  startPracticeApp,
} from "./stranger/practice-app.js";
import { checksFor } from "./stranger/run.js";

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "stranger-test-"));
  made.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

async function stranger(
  dir: string,
  flags: StrangerFlags = {},
  env: NodeJS.ProcessEnv = { ...process.env, ...PRACTICE_ENV },
) {
  let out = "";
  let err = "";
  const code = await runStranger(dir, flags, {
    env,
    now: () => new Date("2026-12-25T00:00:00Z"),
    out: (t) => (out += t),
    err: (t) => (err += t),
  });
  return { code, out, err };
}

const findingsIn = (dir: string): Finding[] =>
  (
    JSON.parse(
      readFileSync(join(dir, ".rachetari/stranger-report.json"), "utf8"),
    ) as { findings: Finding[] }
  ).findings;

const resultsOf = (findings: readonly Finding[]): Record<string, Result> =>
  Object.fromEntries(findings.map((f) => [`${f.id} · ${f.title}`, f.result]));

const all = (result: Result, keyboard: boolean): Record<string, Result> =>
  Object.fromEntries(
    checksFor("")
      .filter((c) => c.id.startsWith("keys.") === keyboard)
      .map((c) => [`${c.id} · ${c.title}`, result]),
  );

const only = (
  results: Record<string, Result>,
  keyboard: boolean,
): Record<string, Result> =>
  Object.fromEntries(
    Object.entries(results).filter(([k]) => k.startsWith("keys.") === keyboard),
  );

const LOCAL = "sec.transport · Traffic anyone on the way can read";
const MESSAGES = "sec.rate · Sending many emails or texts";
const AXE = "keys.axe · Automatic accessibility check (axe)";
const hasBrowser = findBrowser(process.env) !== undefined;
const browserTest = it.skipIf(!hasBrowser);
const why = hasBrowser ? "" : " (skipped: no browser on this machine)";

async function testPractice(kind: PracticeKind) {
  const app = await startPracticeApp(kind);
  const dir = project({
    "stranger.json": JSON.stringify(practiceConfig(app.url)),
    ".env.local": emulatorEnv(app.url),
  });
  const ran = await stranger(dir);
  const note = await fetch(`${app.url}/api/notes/1`).then((r) => r.text());
  await app.stop();
  return { ...ran, dir, note, results: resultsOf(findingsIn(dir)) };
}
type Tested = Awaited<ReturnType<typeof testPractice>>;

describe("an app with every hole", () => {
  let ran: Tested;
  beforeAll(async () => {
    ran = await testPractice("open");
  }, 60_000);

  it("is broken into by every check, and exits 1", () => {
    expect(only(ran.results, false)).toEqual({
      ...all("broke in", false),
      [LOCAL]: "not tried",
      // Whether the messages really went out can't be told from the answers.
      [MESSAGES]: "unproven",
    });
    expect(ran.code).toBe(1);
  });

  browserTest(`fails every keyboard check${why}`, () => {
    expect(only(ran.results, true)).toEqual({
      ...all("broke in", true),
      [AXE]: "not tried",
    });
  });

  browserTest(`sends nothing while it presses the page's keys${why}`, () => {
    expect(ran.note).not.toContain("changed by the walk");
  });

  it("prints and writes no secret and nobody's data", () => {
    const written = [
      ran.out,
      readFileSync(join(ran.dir, ".rachetari/stranger-report.md"), "utf8"),
      readFileSync(join(ran.dir, ".rachetari/stranger-report.json"), "utf8"),
    ].join("\n");
    for (const value of [
      ...Object.values(PRACTICE_ENV),
      "Ada Lovelace",
      "$2b$",
      "sk_live_x",
      "sid=",
    ])
      expect(written).not.toContain(value);
  });

  it("gives the request to try again, with names where the secrets go", () => {
    expect(ran.out).toMatch(
      /curl -i -H 'Cookie: <account B'\\''s cookie>' 'http:\/\/127\.0\.0\.1:\d+\/api\/notes\/1'/,
    );
    expect(ran.out).toContain(`"email":"'"$STRANGER_A_EMAIL"'"`);
  });
});

describe("the same app with every hole closed", () => {
  let ran: Tested;
  beforeAll(async () => {
    ran = await testPractice("closed");
  }, 60_000);

  it("holds against every check, and exits 0", () => {
    expect(only(ran.results, false)).toEqual({
      ...all("held", false),
      [LOCAL]: "not tried",
    });
    expect(only(ran.results, true)).not.toContain("broke in");
    expect(ran.code).toBe(0);
  });

  browserTest(`passes every keyboard check${why}`, () => {
    expect(only(ran.results, true)).toEqual({
      ...all("held", true),
      [AXE]: "not tried",
    });
  });
});

describe("an app that answers every address with its one page", () => {
  it("raises no false alarm, and never calls an address it can't judge held", async () => {
    const { results } = await testPractice("one page for everything");
    const broken = Object.entries(results).filter(([, r]) => r === "broke in");
    // Its headers really are missing, and its sign-in page really has no Email field.
    expect(broken.map(([k]) => k.split(" ")[0])).toEqual(
      hasBrowser ? ["sec.headers", "keys.path"] : ["sec.headers"],
    );
    expect(results["sec.exposed.files · Private files left open"]).toBe("held");
    for (const [name, result] of Object.entries(results))
      if (/access|auth|webhook|db|storage|rate|spend/.test(name))
        expect([name, result]).toEqual([name, "not tried"]);
  });
});

describe("with only an address", () => {
  it("does what needs no account and says what it could not try", async () => {
    const app = await startPracticeApp("closed");
    const dir = project();
    const { code, out } = await stranger(dir, { url: app.url });
    await app.stop();
    const results = resultsOf(findingsIn(dir));
    expect(code).toBe(0);
    expect(results["sec.headers · Protective headers"]).toBe("held");
    expect(results["sec.access.records · Other people's records"]).toBe(
      "not tried",
    );
    expect(out).toContain('stranger.json has no "records"');
  });
});

describe("what it refuses", () => {
  it.each([
    ["no file and no address", {}, {}, "rachetari stranger --init"],
    [
      "a public address nobody claimed",
      {},
      { url: "https://example.com" },
      "add --i-own-this example.com",
    ],
    [
      "a claim for another host",
      {},
      { url: "https://example.com", iOwnThis: ["example.org"] },
      "add --i-own-this example.com",
    ],
    ["not an address", {}, { url: "example" }, "is not a web address"],
    [
      "a password in the file",
      {
        "stranger.json": JSON.stringify({
          url: "http://localhost:1",
          accounts: {
            a: { signIn: { request: "POST /in", json: { password: "x" } } },
          },
        }),
      },
      {},
      "accounts.a.signIn.json.password holds a value",
    ],
    [
      "a request that deletes",
      {
        "stranger.json": JSON.stringify({
          url: "http://localhost:1",
          signOut: { request: "DELETE /session" },
        }),
      },
      {},
      "it never deletes",
    ],
  ])("%s", async (_, files, flags, message) => {
    const { code, err } = await stranger(project(files), flags);
    expect(err).toContain(message);
    expect(code).toBe(2);
  });

  it("one account under two names", async () => {
    const { a } = practiceConfig("http://localhost:1").accounts;
    const dir = project({
      "stranger.json": JSON.stringify({
        url: "http://localhost:1",
        accounts: { a, b: a },
      }),
    });
    const { code, err } = await stranger(dir);
    expect(err).toContain("the same account");
    expect(code).toBe(2);
  });

  it("to change a live database through an app on this machine", async () => {
    const app = await startPracticeApp("open");
    try {
      const dir = project({
        "stranger.json": JSON.stringify(practiceConfig(app.url)),
        ".env.local": "TURSO_DATABASE_URL=libsql://shop-me.turso.io\n",
      });
      await stranger(dir);
      const fake = findingsIn(dir).find((f) => f.id === "sec.webhook");
      expect(fake?.result).toBe("not tried");
      expect(JSON.stringify(fake)).toContain(
        "TURSO_DATABASE_URL points at a database that is not on this machine",
      );
    } finally {
      await app.stop();
    }
  });

  it("an app that isn't running", async () => {
    const { code, err } = await stranger(project(), {
      url: "http://127.0.0.1:9",
    });
    expect(err).toContain("could not be reached");
    expect(code).toBe(2);
  });
});

const freePort = (): Promise<number> =>
  new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });

describe("the start command", () => {
  it("starts the app, waits for it and stops it afterwards", async () => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const dir = project({
      "app.mjs": `import { createServer } from "node:http";
setTimeout(() => createServer((_, res) => res.end("hello")).listen(${port}, "127.0.0.1"), 500);`,
      "stranger.json": JSON.stringify({
        url,
        start: { command: "node app.mjs" },
      }),
    });
    const { err } = await stranger(dir);
    expect(err).not.toContain("could not be reached");
    expect(findingsIn(dir).length).toBeGreaterThan(20);
    await expect
      .poll(
        () =>
          fetch(url).then(
            () => "up",
            () => "down",
          ),
        { timeout: 5_000 },
      )
      .toBe("down");
  });

  it("says why when the app ends instead", async () => {
    const dir = project({
      "app.mjs": `console.error("no database"); process.exit(3);`,
      "stranger.json": JSON.stringify({
        url: `http://127.0.0.1:${await freePort()}`,
        start: { command: "node app.mjs" },
      }),
    });
    const { code, err } = await stranger(dir);
    expect(err).toContain('"node app.mjs" ended');
    expect(err).toContain("no database");
    expect(code).toBe(2);
  });
});

describe("--init", () => {
  const files = {
    "package.json": JSON.stringify({
      scripts: { build: "next build", start: "next start -p 3100" },
      dependencies: { next: "1" },
    }),
    ".env.example":
      "NEXT_PUBLIC_SUPABASE_URL=\nNEXT_PUBLIC_SUPABASE_ANON_KEY=\n",
    ".env.local": "STRIPE_WEBHOOK_SECRET=do-not-copy-me\n",
    "app/page.tsx": "",
    "app/(shop)/notes/page.tsx": "",
    "app/login/page.tsx": "",
    "app/api/login/route.ts": "",
    "app/api/notes/[id]/route.ts": "",
    "app/api/profile/route.ts": "",
    "app/api/chat/route.ts": "",
    "app/api/admin/users/route.ts": "",
    "app/api/webhooks/stripe/route.ts": "",
    "supabase/migrations/1.sql": "create table public.orders (id int);",
  };

  it("writes an example from what the project's files say", async () => {
    const dir = project(files);
    const { code } = await stranger(dir, { init: true });
    const text = readFileSync(join(dir, "stranger.json"), "utf8");
    const { config, problems } = parseConfig(text);
    expect(code).toBe(0);
    expect(problems).toEqual([]);
    expect(text).not.toContain("do-not-copy-me");
    expect(config).toMatchObject({
      url: "http://localhost:3100",
      start: { command: "npm run build && npm run start" },
      accounts: { a: { signIn: { request: "POST /api/login" } } },
      private: [{ read: "/api/profile" }],
      admin: [{ read: "/api/admin/users" }],
      payments: [
        {
          request: "POST /api/webhooks/stripe",
          secret: "$STRIPE_WEBHOOK_SECRET",
        },
      ],
      supabase: { url: "$NEXT_PUBLIC_SUPABASE_URL", tables: ["orders"] },
      ai: { request: "POST /api/chat" },
      pages: [{ page: "/" }, { page: "/login" }, { page: "/notes" }],
    });
    expect(config.records?.[0]?.read).toBe(
      "/api/notes/<id of something account A owns>",
    );
  });

  it("finds Firebase, codes, sign-up and what sends messages", async () => {
    const dir = project({
      ".env.local":
        "VITE_FIREBASE_API_KEY=do-not-copy-me\nVITE_FIREBASE_PROJECT_ID=x\nVITE_FIREBASE_DATABASE_URL=x\nVITE_FIREBASE_STORAGE_BUCKET=x\n",
      "firestore.rules": `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // match /old/{id} {}
    match /notes/{id} {
      allow read: if request.auth.uid == resource.data.owner;
      match /comments/{comment} { allow read: if true; }
    }
    match /teams/{team} { allow read: if false; }
  }
}`,
      "database.rules.json":
        '{\n  // closed\n  "rules": { ".read": false, "chats": { "$id": {} } }\n}',
      "server.js": `app.post("/api/register", a); app.post("/api/verify-otp", b);
app.post("/api/forgot-password", c); app.post("/api/contact", d);`,
    });
    await stranger(dir, { init: true });
    const text = readFileSync(join(dir, "stranger.json"), "utf8");
    const { config, problems } = parseConfig(text);
    expect(problems).toEqual([]);
    expect(text).not.toContain("do-not-copy-me");
    expect(config).toMatchObject({
      accounts: {
        a: {
          signIn: { headers: { "x-goog-api-key": "$VITE_FIREBASE_API_KEY" } },
        },
      },
      firebase: {
        projectId: "$VITE_FIREBASE_PROJECT_ID",
        databaseURL: "$VITE_FIREBASE_DATABASE_URL",
        collections: ["notes", "teams"],
        paths: ["/chats"],
        buckets: ["$VITE_FIREBASE_STORAGE_BUCKET"],
      },
      codes: [{ request: "POST /api/verify-otp" }],
      signUp: { request: "POST /api/register" },
      messages: [
        { request: "POST /api/contact" },
        { request: "POST /api/forgot-password" },
      ],
    });
    expect(config.records?.map((r) => [r.read, r.change])).toEqual([
      [expect.stringContaining("/documents/notes/<id of"), undefined],
    ]);
  });

  it("never writes over one that is there", async () => {
    const dir = project({ "stranger.json": "{}" });
    const { code } = await stranger(dir, { init: true });
    expect(code).toBe(2);
    expect(readFileSync(join(dir, "stranger.json"), "utf8")).toBe("{}");
  });

  it("can be run as written: what is blank is not tried", async () => {
    const app = await startPracticeApp("closed");
    const dir = project();
    await stranger(dir, { init: true, url: app.url });
    const { code, out } = await stranger(dir, {}, process.env);
    await app.stop();
    expect(code).toBe(0);
    expect(out).toContain("still has a <...> to fill in");
    expect(existsSync(join(dir, ".rachetari/stranger-report.md"))).toBe(true);
  });
});

it("tries every attack the kit's list gives to the stranger", () => {
  const list = readFileSync(
    new URL("../../../../kit/setup/attacks.md", import.meta.url),
    "utf8",
  );
  const listed = list
    .split("\n")
    .filter((line) => /\|[^|]*\bstranger\b[^|]*\|\s*$/.test(line))
    .map((line) => /`(sec\.[\w.]+)`/.exec(line)?.[1]);
  const tried = new Set(checksFor("").map((c) => c.id));
  expect(listed.length).toBeGreaterThan(15);
  expect(listed.filter((id) => !tried.has(id ?? ""))).toEqual([]);
});
