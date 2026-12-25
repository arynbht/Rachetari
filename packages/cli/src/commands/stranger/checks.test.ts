import { describe, expect, it } from "vitest";

import { openTables } from "./checks/database.js";
import type { Check } from "./checks/check.js";
import { otherPeoplesRecords, withoutSigningIn } from "./checks/access.js";
import { fakePayment } from "./checks/payment.js";
import { spendMoney } from "./checks/rate.js";
import { headers, transport } from "./checks/transport.js";
import { secretsIn } from "./checks/served-scripts.js";
import { createClient } from "./client.js";
import type { StrangerConfig } from "./config.js";
import { createContext } from "./context.js";
import { hostRules, isPrivateHost } from "./hosts.js";
import { settle } from "./outcome.js";

type Site = (url: URL, init: RequestInit) => Response;

const headersOf = (init: RequestInit) => new Headers(init.headers);

/** Runs one check against a made-up site, so public addresses can be tested too. */
async function run(
  check: Check,
  base: string,
  site: Site,
  { allowWrites = false, config = {} as StrangerConfig, limit = 100 } = {},
) {
  const asked: string[] = [];
  const url = new URL(base);
  const client = createClient(
    hostRules([url.host], allowWrites),
    (input, init = {}) => {
      const at = new URL(String(input));
      asked.push(`${init.method} ${at.href}`);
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
  return { ...settle(check.id, check.title, await check.run(ctx)), asked };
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
