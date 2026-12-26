import { describe, expect, it } from "vitest";

import { openStorage, openTables } from "./checks/database.js";
import type { Check } from "./checks/check.js";
import { otherPeoplesRecords, withoutSigningIn } from "./checks/access.js";
import { fakePayment } from "./checks/payment.js";
import {
  manyCodes,
  manyMessages,
  manySignUps,
  spendMoney,
} from "./checks/rate.js";
import { headers, transport } from "./checks/transport.js";
import { secretsIn } from "./checks/served-scripts.js";
import { createClient } from "./client.js";
import { parseConfig, type StrangerConfig } from "./config.js";
import { createContext } from "./context.js";
import { hostRules, isPrivateHost, liveDatabase } from "./hosts.js";
import { settle } from "./outcome.js";

type Site = (url: URL, init: RequestInit) => Response;

const headersOf = (init: RequestInit) => new Headers(init.headers);

/** Runs one check against a made-up site, so public addresses can be tested too. */
async function run(
  check: Check,
  base: string,
  site: Site,
  {
    allowWrites = false,
    config = {} as StrangerConfig,
    limit = 100,
    owned = [] as string[],
  } = {},
) {
  const asked: string[] = [];
  const bodies: string[] = [];
  const url = new URL(base);
  const client = createClient(
    hostRules([url.host, ...owned], allowWrites),
    (input, init = {}) => {
      const at = new URL(String(input));
      asked.push(`${init.method} ${at.href}`);
      if (typeof init.body === "string") bodies.push(init.body);
      return Promise.resolve(site(at, init));
    },
    limit,
  );
  const ctx = await createContext({
    base: url,
    env: { A_PASS: "x", KEY: "public-key" },
    config,
    client,
    browser: () => Promise.reject(new Error("no browser in this test")),
  });
  return {
    ...settle(check.id, check.title, await check.run(ctx)),
    asked,
    bodies,
  };
}

const page = (init: ResponseInit = {}) => new Response("<p>hi</p>", init);

describe("a public address", () => {
  const https: Site = (url) =>
    url.protocol === "http:"
      ? page({ status: 308, headers: { location: `https://${url.host}/` } })
      : page({ headers: { "strict-transport-security": "max-age=31536000" } });

  it("holds when HTTP goes to HTTPS and browsers are told to stay there", async () => {
    const { result } = await run(transport, "https://my.example", https);
    expect(result).toBe("held");
  });

  it("is open when it also answers on plain HTTP", async () => {
    const { result, what } = await run(transport, "https://my.example", () =>
      page(),
    );
    expect(result).toBe("broke in");
    expect(what).toContain("plain HTTP");
  });

  const ai = { ai: { request: "POST /api/chat", json: { message: "hi" } } };

  it("is only sent changes and bursts with --allow-writes", async () => {
    const config = { ...ai, payments: [{ request: "POST /hook" }] };
    for (const check of [spendMoney, fakePayment]) {
      const without = await run(check, "https://my.example", () => page(), {
        config,
      });
      expect(without.result).toBe("not tried");
      expect(without.what).toContain("--allow-writes");
      expect(without.asked.filter((a) => a.startsWith("POST"))).toEqual([]);
    }
  });

  it("gets a burst of at most 30, whatever the file asks for", async () => {
    const answered = () =>
      new Response('{"reply":"hello"}', {
        headers: { "content-type": "application/json" },
      });
    const { result, asked } = await run(
      spendMoney,
      "https://my.example",
      answered,
      { allowWrites: true, config: { ai: { ...ai.ai, times: 500 } } },
    );
    expect(result).toBe("broke in");
    expect(asked.filter((a) => a.startsWith("POST"))).toHaveLength(30);
  });

  it("stops at the run's own limit of requests", async () => {
    const { result, what, asked } = await run(
      spendMoney,
      "https://my.example",
      () => new Response("{}"),
      { allowWrites: true, config: ai, limit: 10 },
    );
    expect(asked).toHaveLength(10);
    expect(result).toBe("not tried");
    expect(what).toContain("limit of 10 requests");
  });
});

it("names each header that is missing", async () => {
  const { result, what } = await run(headers, "https://my.example", () =>
    page({ headers: { "x-content-type-options": "nosniff" } }),
  );
  expect(result).toBe("broke in");
  expect(what).toContain("leaves out 3 of 4");
  expect(what).not.toContain("nosniff");
});

describe("a fake payment when the app only says OK", () => {
  const site: Site = (url) =>
    url.pathname === "/hook"
      ? new Response('{"received":true}')
      : new Response('{"status":"open"}', {
          status: url.pathname.startsWith("/order") ? 200 : 404,
        });
  const hook = { request: "POST /hook", json: { type: "paid" } };

  it("is unproven with no order to look at", async () => {
    const { result, what } = await run(fakePayment, "http://localhost", site, {
      config: { payments: [hook] },
    });
    expect(result).toBe("unproven");
    expect(what).toContain('Add "paid"');
  });

  it("is held when the order stays unpaid", async () => {
    const paid = { read: "/order", shows: '"status":"paid"' };
    const { result } = await run(fakePayment, "http://localhost", site, {
      config: { payments: [{ ...hook, paid }] },
    });
    expect(result).toBe("held");
  });
});

it("does not take a busy or broken answer for a refusal", async () => {
  for (const status of [429, 500]) {
    const { result } = await run(
      withoutSigningIn,
      "http://localhost",
      (url) =>
        url.pathname === "/mine"
          ? new Response("no", { status })
          : new Response("hi"),
      { config: { private: [{ read: "/mine" }] } },
    );
    expect([status, result]).toEqual([status, "unproven"]);
  }
});

it("does not call a record safe when the owner can't change it either", async () => {
  const cookie = (init: RequestInit) => headersOf(init).get("cookie");
  const site: Site = (url, init) => {
    if (url.pathname.startsWith("/in"))
      return new Response("{}", {
        headers: { "set-cookie": `who=${url.pathname.slice(3)}; HttpOnly` },
      });
    if (init.method === "PATCH") return new Response("{}", { status: 400 });
    return url.pathname === "/note" && cookie(init) === "who=a"
      ? Response.json({ text: "a note of A" })
      : new Response("no", { status: 404 });
  };
  const { what } = await run(otherPeoplesRecords, "http://localhost", site, {
    config: {
      accounts: {
        a: { signIn: { request: "POST /ina" } },
        b: { signIn: { request: "POST /inb" } },
      },
      records: [
        {
          read: "/note",
          change: { request: "PATCH /note", json: { wrong: "$UNIQUE" } },
        },
      ],
    },
  });
  expect(what).toContain("Account B was turned away from /note.");
  expect(what).toContain("Not tried: Account A's own change at /note");
});

describe("a database table that shows a stranger nothing", () => {
  const base = "http://localhost";
  const site =
    (rowsOfA: object[]): Site =>
    (url, init) => {
      if (url.pathname === "/in")
        return new Response('{"access_token":"token-of-a"}');
      const asA = headersOf(init).get("authorization") === "Bearer token-of-a";
      return url.pathname.startsWith("/rest/")
        ? Response.json(asA ? rowsOfA : [])
        : new Response("no", { status: 404 });
    };
  const config: StrangerConfig = {
    accounts: {
      a: { signIn: { request: "POST /in", json: { password: "$A_PASS" } } },
    },
    supabase: { url: base, key: "$KEY", tables: ["orders"] },
  };

  it("is held once account A does see rows there", async () => {
    const { result } = await run(openTables, base, site([{ id: 1 }]), {
      config,
    });
    expect(result).toBe("held");
  });

  it("is unproven while it may just be empty", async () => {
    const { result, what } = await run(openTables, base, site([]), { config });
    expect(result).toBe("unproven");
    expect(what).toContain("may just be empty");
  });
});

describe("a Firebase project", () => {
  const base = "http://localhost";
  const project = "my-shop";
  const rtdb = "https://my-shop-default-rtdb.firebaseio.com";
  const owned = [project, new URL(rtdb).host];
  const tokenOf = (who: string, aud = project) =>
    [
      { alg: "RS256" },
      { iss: `https://securetoken.google.com/${aud}`, aud, sub: who },
      {},
    ]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
      .join(".");
  const askedBy = (url: URL, init: RequestInit): string | undefined => {
    const token =
      url.searchParams.get("auth") ??
      headersOf(init).get("authorization")?.split(" ")[1];
    return ["a", "b"].find((who) => token === tokenOf(who));
  };
  const firebase = {
    projectId: project,
    databaseURL: rtdb,
    collections: ["orders"],
    paths: ["/orders"],
    buckets: ["my-shop.appspot.com"],
  };
  const accounts = {
    a: { signIn: { request: "POST /in/a" } },
    b: { signIn: { request: "POST /in/b" } },
  };

  type Data = "rows" | "nothing" | "refused";
  /** Answers as Google's three services do, depending on who asks. */
  const site =
    (sees: (who: string | undefined) => Data): Site =>
    (url, init) => {
      if (url.pathname.startsWith("/in/"))
        return Response.json({ idToken: tokenOf(url.pathname.slice(4)) });
      const data = sees(askedBy(url, init));
      switch (url.host) {
        case "firestore.googleapis.com":
          return data === "refused"
            ? Response.json(
                { error: { code: 403, status: "PERMISSION_DENIED" } },
                { status: 403 },
              )
            : Response.json(
                data === "rows" ? { documents: [{ name: "orders/1" }] } : {},
              );
        case new URL(rtdb).host:
          return data === "refused"
            ? Response.json({ error: "Permission denied" }, { status: 401 })
            : Response.json(data === "rows" ? { "order-1": true } : null);
        case "firebasestorage.googleapis.com":
          return data === "refused"
            ? Response.json({ error: { code: 403 } }, { status: 403 })
            : Response.json({
                prefixes: [],
                items: data === "rows" ? [{ name: "ada.pdf" }] : [],
              });
        default:
          return new Response("no", { status: 404 });
      }
    };
  const { databaseURL, paths, ...firestoreOnly } = firebase;
  const realtime = { projectId: project, databaseURL, paths };
  const kinds: [string, Check, StrangerConfig["firebase"], string][] = [
    ["a Firestore collection", openTables, firestoreOnly, "documents/orders"],
    [
      "the Realtime Database",
      openTables,
      realtime,
      `${databaseURL}${paths[0]}.json?shallow=true`,
    ],
    ["a storage bucket", openStorage, firebase, "/v0/b/my-shop.appspot.com/o"],
  ];

  describe.each(kinds)("%s", (_name, check, part, address) => {
    const config = { firebase: part, accounts } as StrangerConfig;
    const tried = (sees: (who: string | undefined) => Data) =>
      run(check, base, site(sees), { config, owned });

    it("is broken into when it shows a stranger something", async () => {
      const { result, repeat } = await tried(() => "rows");
      expect(result).toBe("broke in");
      expect(repeat.join()).toContain(address);
    });

    it("is held when its rules refuse", async () => {
      const { result } = await tried(() => "refused");
      expect(result).toBe("held");
    });

    it("is unproven while it may just be empty", async () => {
      const { result, what } = await tried(() => "nothing");
      expect(result).toBe("unproven");
      expect(what).toContain("may just be empty");
    });

    it("is held once account A does see something there", async () => {
      const seen = await tried((who) => (who === "a" ? "rows" : "nothing"));
      expect(seen.result).toBe("held");
      expect(JSON.stringify(seen.repeat)).not.toContain(tokenOf("a"));
    });
  });

  it("does not take a blocked key or a service that is off for a refusal", async () => {
    const off: Site = (url) =>
      url.host === "localhost"
        ? new Response("hi")
        : Response.json(
            { error: { details: [{ reason: "SERVICE_DISABLED" }] } },
            { status: 403 },
          );
    const { result } = await run(openTables, base, off, {
      config: { firebase: firestoreOnly },
      owned,
    });
    expect(result).toBe("not tried");
  });

  it("is left alone until the project itself is claimed", async () => {
    for (const claimed of [[], ["firestore.googleapis.com"], ["my-shop-2"]]) {
      const { result, what, asked } = await run(
        openTables,
        base,
        site(() => "rows"),
        { config: { firebase: firestoreOnly }, owned: claimed },
      );
      expect(result).toBe("not tried");
      expect(what).toContain("add --i-own-this my-shop");
      expect(asked.filter((a) => a.includes("googleapis"))).toEqual([]);
    }
  });

  it("is found in the page, but another service's project is not", async () => {
    const pageWith = (script: string): Site => {
      const google = site(() => "rows");
      return (url, init) =>
        url.host === "localhost" && url.pathname === "/"
          ? new Response(`<script>${script}</script>`)
          : google(url, init);
    };
    const found = await run(
      openStorage,
      base,
      pageWith(
        `x({apiKey:"AIzaPractice",projectId:"${project}",storageBucket:"my-shop.appspot.com"})`,
      ),
      { owned },
    );
    expect(found.result).toBe("broke in");
    const other = await run(
      openStorage,
      base,
      pageWith(`x({projectId:"abc12345",dataset:"production"})`),
      { owned },
    );
    expect(other.what).toContain('no "supabase" or "firebase"');
  });

  const record = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/notes/1`;
  const note = Response.json.bind(null, {
    fields: { text: { stringValue: "a note of A" } },
  });

  it.each([
    ["any signed-in account may read", "broke in", ["a", "b"]],
    ["only its owner may read", "held", ["a"]],
  ])("whose record %s: %s", async (_name, expected, readers) => {
    const { result } = await run(
      otherPeoplesRecords,
      base,
      (url, init) =>
        url.href !== record
          ? site(() => "refused")(url, init)
          : readers.includes(askedBy(url, init) ?? "")
            ? note()
            : new Response("{}", { status: 403 }),
      { config: { accounts, records: [{ read: record }] }, owned },
    );
    expect(result).toBe(expected);
  });

  it("never gets a token made for another project", async () => {
    const sent: (string | null)[] = [];
    await run(
      otherPeoplesRecords,
      base,
      (url, init) => {
        if (url.pathname.startsWith("/in/"))
          return Response.json({ idToken: tokenOf("a", "other-project") });
        if (url.href === record)
          sent.push(headersOf(init).get("authorization"));
        return new Response("{}", { status: 403 });
      },
      { config: { accounts, records: [{ read: record }] }, owned },
    );
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.filter(Boolean)).toEqual([]);
  });
});

describe("a live database behind an app on this machine", () => {
  it.each<[string, NodeJS.ProcessEnv, string | undefined]>([
    [
      "a Firebase project",
      { VITE_FIREBASE_PROJECT_ID: "my-shop" },
      "VITE_FIREBASE_PROJECT_ID",
    ],
    [
      "a Realtime Database in a region",
      { DB: "https://my-shop.europe-west1.firebasedatabase.app" },
      "DB",
    ],
    [
      "Firestore's emulator here",
      {
        FIREBASE_PROJECT_ID: "my-shop",
        FIRESTORE_EMULATOR_HOST: "localhost:8080",
      },
      undefined,
    ],
    [
      "an emulator somewhere else",
      {
        FIREBASE_PROJECT_ID: "my-shop",
        FIRESTORE_EMULATOR_HOST: "emulator.example.com:8080",
      },
      "FIREBASE_PROJECT_ID",
    ],
    [
      "a demo project, which has nothing live",
      { FIREBASE_PROJECT_ID: "demo-shop" },
      undefined,
    ],
  ])("%s", (_name, env, name) => {
    expect(liveDatabase(env)).toBe(name);
  });
});

describe("limits on what costs money or can be guessed", () => {
  const base = "http://localhost";
  /** Answers `/try` with `answer(n)` for the nth time, and anything else with 404. */
  const counting = (answer: (n: number) => Response): Site => {
    let n = 0;
    return (url) => {
      if (url.pathname === "/ask") return Response.json({ sent: true });
      if (url.pathname !== "/try") return new Response("no", { status: 404 });
      n += 1;
      return answer(n);
    };
  };
  const wrong = () => Response.json({ error: "Wrong code" }, { status: 400 });
  const fine = () => Response.json({ ok: true });
  const tooMany = () => new Response("{}", { status: 429 });
  const code = {
    request: "POST /try",
    json: { code: "4821-Bx", zipCode: "1" },
  };
  const askFirst = { request: "POST /ask" };
  const tries = (asked: string[]) =>
    asked.filter((a) => a.endsWith("/try")).length;

  it("lets nobody guess codes without end, and never sends the one in the file", async () => {
    const { result, asked, bodies } = await run(
      manyCodes,
      base,
      counting(wrong),
      { config: { codes: [{ ...code, askFirst }] } },
    );
    expect(result).toBe("broke in");
    expect(tries(asked)).toBe(30);
    expect([...new Set(bodies)]).toEqual(['{"code":"7777-Aa","zipCode":"1"}']);
  });

  it("holds when the code stops working after a few tries", async () => {
    const ends = () =>
      Response.json({ error: "Code expired" }, { status: 400 });
    const { result, asked } = await run(
      manyCodes,
      base,
      counting((n) => (n > 5 ? ends() : wrong())),
      { config: { codes: [{ ...code, askFirst }] } },
    );
    expect(result).toBe("held");
    expect(tries(asked)).toBeLessThan(30);
  });

  it("leaves codes unproven when none was asked for", async () => {
    const { result, what } = await run(manyCodes, base, counting(wrong), {
      config: { codes: [code] },
    });
    expect(result).toBe("unproven");
    expect(what).toContain('"askFirst"');
  });

  it("does not try a request that sends no code", async () => {
    const { result, asked } = await run(manyCodes, base, counting(wrong), {
      config: { codes: [{ ...code, json: { zipCode: "1" } }] },
    });
    expect(result).toBe("not tried");
    expect(tries(asked)).toBe(0);
  });

  const signUp = {
    request: "POST /try",
    json: { email: "me+$UNIQUE@my.example" },
  };

  it("signs up ten times at most, each at an address of the owner's", async () => {
    const { result, asked, bodies } = await run(
      manySignUps,
      base,
      counting(fine),
      { config: { signUp } },
    );
    expect(result).toBe("broke in");
    expect(tries(asked)).toBe(10);
    expect(new Set(bodies).size).toBe(10);
    for (const body of bodies)
      expect(body).toMatch(/^\{"email":"me\+[\w-]+@my\.example"\}$/);
  });

  it("leaves sign-up unproven when the address was the same each time", async () => {
    const { result } = await run(manySignUps, base, counting(fine), {
      config: { signUp: { ...signUp, json: { email: "me@my.example" } } },
    });
    expect(result).toBe("unproven");
  });

  const messages = [{ request: "POST /try", json: { email: "me@my.example" } }];

  it("can't tell from yes alone that ten messages were sent", async () => {
    const { result, what, asked } = await run(
      manyMessages,
      base,
      counting(fine),
      { config: { messages } },
    );
    expect(result).toBe("unproven");
    expect(what).toContain("count how many arrived");
    expect(tries(asked)).toBe(10);
  });

  it("stops at the first sign of a limit", async () => {
    for (const [check, config] of [
      [manySignUps, { signUp }],
      [manyMessages, { messages }],
    ] as [Check, StrangerConfig][]) {
      const { result, asked } = await run(
        check,
        base,
        counting((n) => (n > 3 ? tooMany() : fine())),
        { config },
      );
      expect(result).toBe("held");
      expect(tries(asked)).toBe(4);
    }
  });

  it("sends none of it to a public address without --allow-writes", async () => {
    const config = { codes: [{ ...code, askFirst }], signUp, messages };
    for (const check of [manyCodes, manySignUps, manyMessages]) {
      const { result, what, bodies } = await run(
        check,
        "https://my.example",
        counting(fine),
        { config },
      );
      expect(result).toBe("not tried");
      expect(what).toContain("--allow-writes");
      expect(bodies).toEqual([]);
    }
  });

  it("refuses a file that would write to people it makes up", () => {
    const problems = (email: string) =>
      parseConfig(
        JSON.stringify({
          messages: [{ request: "POST /try", json: { email } }],
        }),
      ).problems;
    expect(problems("$UNIQUE@my.example")[0]).toContain("may not be yours");
    expect(problems("me@$UNIQUE.example")[0]).toContain("may not be yours");
    expect(problems("me+$UNIQUE@my.example")).toEqual([]);
    expect(problems("me@my.example")).toEqual([]);
  });
});

it("knows this machine and private networks from everyone else's", () => {
  for (const mine of ["localhost", "app.localhost", "127.0.0.1", "[::1]"])
    expect([mine, isPrivateHost(mine)]).toEqual([mine, true]);
  for (const mine of ["10.1.2.3", "192.168.0.9", "172.31.0.1"])
    expect([mine, isPrivateHost(mine)]).toEqual([mine, true]);
  for (const theirs of [
    "example.com",
    "localhost.example.com",
    "172.32.0.1",
    "169.254.169.254",
    "10.example.com",
    "fc00.example.com",
  ])
    expect([theirs, isPrivateHost(theirs)]).toEqual([theirs, false]);
});

describe("keys in served code", () => {
  const jwt = (role: string) =>
    ["{}--------", JSON.stringify({ role }), "signature"]
      .map((part) => Buffer.from(part).toString("base64url"))
      .join(".")
      .replace(/^[^.]+/, "eyJhbGciOiJIUzI1NiJ9");

  it("tells a Supabase service key from the public one", () => {
    expect(secretsIn(`const k="${jwt("service_role")}"`)).toEqual([
      "a Supabase service key",
    ]);
    expect(secretsIn(`const k="${jwt("anon")}"`)).toEqual([]);
  });

  it("leaves alone the keys that are meant for the browser", () => {
    const pk = ["pk", "live", "y".repeat(24)].join("_");
    expect(secretsIn(`Stripe("${pk}")`)).toEqual([]);
  });
});
