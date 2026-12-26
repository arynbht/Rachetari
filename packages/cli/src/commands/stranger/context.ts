import { randomBytes } from "node:crypto";

import { type Answer, type Client, type Visitor } from "./client.js";
import {
  hasBlank,
  isPageSignIn,
  type Section,
  type StrangerConfig,
} from "./config.js";
import type { Browser } from "./keyboard/browser.js";
import { signInOnPage } from "./keyboard/sign-in.js";
import { attempt, CantTry, notTried, type Outcome } from "./outcome.js";
import { type Session, signInByRequest } from "./session.js";
import { LABEL, type Who } from "./who.js";

/** What each part of stranger.json is for, said when it is missing. */
const MISSING: Record<Section, string> = {
  accounts: "two ordinary test accounts",
  signOut: "the sign-out request",
  private: "addresses that need signing in",
  records: "an address that holds something only account A may see",
  admin: "admin addresses",
  payments: "the address your payment provider calls",
  supabase: "the database address and its public key",
  firebase: "the project's id",
  codes: "the request that checks a one-time or reset code",
  signUp: "the request that makes an account",
  messages: "requests that send an email or a text",
  ai: "the address that costs money each time",
  pages: "pages to walk through",
  keyboardPath: "steps to do by keyboard",
};

const missing = (name: Section): string =>
  `stranger.json has no "${name}" (${MISSING[name]}).`;
const blank = (name: Section): string =>
  `"${name}" in stranger.json still has a <...> to fill in.`;

/** Everything a check may use. What isn't there throws `CantTry` with the reason. */
export interface Context {
  base: URL;
  env: NodeJS.ProcessEnv;
  config: StrangerConfig;
  client: Client;
  /** The first page, and what the site answers to addresses that don't exist. */
  home: Answer;
  nonsense: Answer[];
  /** A development server shows its code and its errors on purpose. */
  devServer: boolean;
  at(address: string): URL;
  section<K extends Section>(name: K): NonNullable<StrangerConfig[K]>;
  account(who: Who): Promise<Session>;
  /** Account A when it can sign in: for checks that can also do without. */
  accountIfAny(): Promise<Session | undefined>;
  browser(): Promise<Browser>;
  /** What the site shows anyone, and shows `visitor` on its first page. */
  shownToAll(visitor?: Visitor): Promise<Answer[]>;
}

const DEV_SERVER =
  /\/@vite\/client|\/@react-refresh|\/_next\/static\/development\/|webpack-dev-server|\[turbopack\]_browser_dev|react-refresh/;

export interface ContextInput {
  base: URL;
  env: NodeJS.ProcessEnv;
  config: StrangerConfig;
  client: Client;
  browser: () => Promise<Browser>;
}

function once<K, V>(make: (key: K) => Promise<V>): (key: K) => Promise<V> {
  const made = new Map<K, Promise<V>>();
  return (key) => {
    const known = made.get(key) ?? make(key);
    made.set(key, known);
    return known;
  };
}

async function signIn(input: ContextInput, who: Who): Promise<Session> {
  const { base, env, client, config } = input;
  const account = config.accounts?.[who];
  if (!account) throw new CantTry(missing("accounts"));
  if (hasBlank(account)) throw new CantTry(blank("accounts"));
  return isPageSignIn(account.signIn)
    ? signInOnPage(await input.browser(), account.signIn, who, base, env)
    : signInByRequest(client, account.signIn, LABEL[who], base, env);
}

export async function createContext(input: ContextInput): Promise<Context> {
  const { base, client } = input;
  const config = { pages: [{ page: "/" }], ...input.config };
  const at = (address: string) => new URL(address, base);
  const home = await client.open(base);
  if (home.status >= 500)
    throw new CantTry(`${base.href} answers with an error (${home.status}).`);
  const odd = `stranger-${randomBytes(4).toString("hex")}`;
  const nonsense = [
    await client.open(at(`/${odd}`)),
    await client.open(at(`/api/${odd}`)),
  ];
  const account = once((who: Who) => signIn(input, who));
  const homeAs = once((visitor: Visitor) => client.open(base, visitor));
  return {
    ...input,
    config,
    home,
    nonsense,
    devServer: DEV_SERVER.test(home.body),
    at,
    account,
    accountIfAny: () =>
      account("a").catch((e: unknown) => {
        if (e instanceof CantTry) return undefined;
        throw e;
      }),
    section: (name) => {
      const value = config[name];
      if (value === undefined || (Array.isArray(value) && value.length === 0))
        throw new CantTry(missing(name));
      // Entries of a list stand alone; the steps of a path only work together.
      const whole = !Array.isArray(value) || name === "keyboardPath";
      if (whole && hasBlank(value)) throw new CantTry(blank(name));
      return value;
    },
    shownToAll: async (visitor) => [
      home,
      ...nonsense,
      ...(visitor ? [await homeAs(visitor)] : []),
    ],
  };
}

type ListSection =
  "private" | "records" | "admin" | "payments" | "pages" | "codes" | "messages";
type Entry<K extends ListSection> = NonNullable<StrangerConfig[K]>[number];

/** Runs `run` on each entry of a list, or says what is missing or still blank. */
export function forEachIn<K extends ListSection>(
  ctx: Context,
  name: K,
  run: (entry: Entry<K>) => Promise<Outcome | Outcome[]>,
): Promise<Outcome[]> {
  return attempt(async () => {
    const all: Outcome[] = [];
    for (const entry of ctx.section(name) as Entry<K>[])
      all.push(
        ...(hasBlank(entry)
          ? [notTried(blank(name))]
          : await attempt(() => run(entry))),
      );
    return all;
  });
}
