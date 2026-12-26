import { randomBytes } from "node:crypto";

import { CantTry } from "./outcome.js";

/** A request as stranger.json writes it: `"POST /api/login"` and what to send. */
export interface RequestSpec {
  request: string;
  json?: unknown;
  form?: Record<string, string>;
  headers?: Record<string, string>;
}

export interface RequestSignIn extends RequestSpec {
  /** Where the answer holds a sign-in token, such as `session.access_token`. */
  tokenAt?: string;
}

export interface PageSignIn {
  page: string;
  /** The name a person sees on each field, and what to type there. */
  fields: Record<string, string>;
  button?: string;
}

export interface Account {
  signIn: RequestSignIn | PageSignIn;
}

/** An address, and optionally words only its real content has. */
export interface Address {
  read: string;
  shows?: string;
}

export interface RecordAddress extends Address {
  change?: RequestSpec;
}

export interface Payment extends RequestSpec {
  signatureHeader?: string;
  /** `$NAME` of the Stripe signing secret; without it a real event can't be repeated. */
  secret?: string;
  paid?: { read: string; shows: string };
}

export interface Supabase {
  url: string;
  key: string;
  tables?: string[];
  publicTables?: string[];
  buckets?: string[];
  publicBuckets?: string[];
}

/** The parts of the web config that say where the data is. Its key opens nothing. */
export interface Firebase {
  projectId: string;
  databaseURL?: string;
  collections?: string[];
  publicCollections?: string[];
  /** Parts of the Realtime Database, such as `/orders`. */
  paths?: string[];
  publicPaths?: string[];
  buckets?: string[];
  publicBuckets?: string[];
}

export interface CodeCheck extends RequestSpec {
  /** Sends a code to an address of the owner's, so there is one to guess. */
  askFirst?: RequestSpec;
}

export interface KeyboardPage {
  page: string;
  as?: "a" | "b";
}

export interface PathStep {
  open?: string;
  /** Tab until the control with this name has the focus. */
  to?: string;
  type?: string;
  press?: string;
  see?: string;
}

export interface StrangerConfig {
  url?: string;
  start?: { command: string; ready?: string; waitSeconds?: number };
  accounts?: { a?: Account; b?: Account };
  signOut?: RequestSpec;
  private?: Address[];
  records?: RecordAddress[];
  admin?: Address[];
  payments?: Payment[];
  supabase?: Supabase;
  firebase?: Firebase;
  codes?: CodeCheck[];
  signUp?: RequestSpec;
  messages?: RequestSpec[];
  ai?: RequestSpec & { times?: number };
  pages?: KeyboardPage[];
  keyboardPath?: PathStep[];
}

export type Section = Exclude<keyof StrangerConfig, "url" | "start">;

const SECTIONS: readonly string[] = [
  "url",
  "start",
  "accounts",
  "signOut",
  "private",
  "records",
  "admin",
  "payments",
  "supabase",
  "firebase",
  "codes",
  "signUp",
  "messages",
  "ai",
  "pages",
  "keyboardPath",
];

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

/** `"// records": "..."` keys are notes for the reader; `--init` writes them. */
function withoutNotes(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNotes);
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([k]) => !k.startsWith("//"))
      .map(([k, v]) => [k, withoutNotes(v)]),
  );
}

const ENV_REF = /^\$([A-Za-z_][A-Za-z0-9_]*)$/;
const SECRET_NAME = /pass|pwd|secret|token|api[-_ ]?key|authorization|cookie/i;

/** Secrets belong in the environment: a value under a secret-looking name must be `$NAME`. */
function writtenSecrets(value: unknown, at: string): string[] {
  if (Array.isArray(value))
    return value.flatMap((v, i) => writtenSecrets(v, `${at}[${i}]`));
  if (!isObject(value)) return [];
  return Object.entries(value).flatMap(([k, v]) =>
    typeof v === "string" && SECRET_NAME.test(k) && !ENV_REF.test(v)
      ? [
          `${at}.${k} holds a value. Put the value in an environment variable and write its name here, like "$STRANGER_A_PASSWORD"`,
        ]
      : writtenSecrets(v, `${at}.${k}`),
  );
}

function requestProblems(spec: unknown, at: string): string[] {
  if (!isObject(spec) || !isText(spec["request"]))
    return [`${at} needs a "request", such as "POST /api/login"`];
  if (!/^(GET|POST|PUT|PATCH) (\S+|.*<[^<>]+>.*)$/.test(spec["request"]))
    return [
      `${at}.request must be GET, POST, PUT or PATCH and an address, such as "POST /api/login" (it never deletes)`,
    ];
  return ["json", "form", "headers"].flatMap((k) =>
    writtenSecrets(spec[k], `${at}.${k}`),
  );
}

const OWN_ADDRESS = /^[^\s@$]+\+\$UNIQUE@/;

/** A made-up word in an address would write to a stranger; after a plus it is still yours. */
function recipientProblems(value: unknown, at: string): string[] {
  if (typeof value === "string")
    return value.includes("$UNIQUE") &&
      value.includes("@") &&
      !OWN_ADDRESS.test(value)
      ? [
          `${at} would write to addresses that may not be yours. Give one address of your own, or "you+$UNIQUE@your.domain"`,
        ]
      : [];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([k, v]) =>
    recipientProblems(v, `${at}.${k}`),
  );
}

const messageProblems = (spec: unknown, at: string): string[] => [
  ...requestProblems(spec, at),
  ...recipientProblems(spec, at),
];

const codeProblems = (spec: unknown, at: string): string[] => [
  ...requestProblems(spec, at),
  ...(isObject(spec) && spec["askFirst"] !== undefined
    ? messageProblems(spec["askFirst"], `${at}.askFirst`)
    : []),
];

function accountProblems(account: unknown, at: string): string[] {
  const signIn = isObject(account) ? account["signIn"] : undefined;
  if (isObject(signIn) && isText(signIn["page"]))
    return isObject(signIn["fields"])
      ? writtenSecrets(signIn["fields"], `${at}.signIn.fields`)
      : [`${at}.signIn needs "fields": the name of each field and its value`];
  return requestProblems(signIn, `${at}.signIn`);
}

function addresses(value: unknown, at: string, problems: string[]): Address[] {
  if (!Array.isArray(value)) {
    problems.push(`${at} must be a list`);
    return [];
  }
  return value.flatMap((entry, i) => {
    const address = typeof entry === "string" ? { read: entry } : entry;
    if (isObject(address) && isText(address["read"]))
      return [address as unknown as Address];
    problems.push(`${at}[${i}] needs "read": the address to open`);
    return [];
  });
}

function pagesOf(value: unknown, problems: string[]): KeyboardPage[] {
  if (!Array.isArray(value)) {
    problems.push("pages must be a list");
    return [];
  }
  return value.flatMap((entry, i) => {
    const page = typeof entry === "string" ? { page: entry } : entry;
    if (isObject(page) && isText(page["page"]))
      return [page as unknown as KeyboardPage];
    problems.push(`pages[${i}] needs "page": the address to open`);
    return [];
  });
}

function listProblems(
  value: unknown,
  at: string,
  each: (entry: unknown, at: string) => string[],
): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return [`${at} must be a list`];
  return value.flatMap((entry, i) => each(entry, `${at}[${i}]`));
}

const paymentProblems = (entry: unknown, at: string): string[] => {
  const problems = requestProblems(entry, at);
  if (!isObject(entry)) return problems;
  const { secret, paid } = entry;
  if (secret !== undefined && !(isText(secret) && ENV_REF.test(secret)))
    problems.push(`${at}.secret must be the name of a variable, like "$NAME"`);
  if (
    paid !== undefined &&
    !(isObject(paid) && isText(paid["read"]) && isText(paid["shows"]))
  )
    problems.push(
      `${at}.paid needs "read" (an address) and "shows" (words that are only there once it is paid)`,
    );
  return problems;
};

function shapeProblems(raw: Json): string[] {
  const accounts = isObject(raw["accounts"]) ? raw["accounts"] : {};
  const optional = (key: string) =>
    raw[key] === undefined ? [] : requestProblems(raw[key], key);
  const { supabase, firebase, signUp } = raw;
  const start = raw["start"];
  return [
    ...Object.keys(raw)
      .filter((k) => !SECTIONS.includes(k))
      .map((k) => `"${k}" is not something stranger.json has`),
    ...Object.entries(accounts).flatMap(([k, v]) =>
      k === "a" || k === "b"
        ? accountProblems(v, `accounts.${k}`)
        : [`accounts has "a" and "b", not "${k}"`],
    ),
    ...optional("signOut"),
    ...optional("ai"),
    ...(signUp === undefined ? [] : messageProblems(signUp, "signUp")),
    ...listProblems(raw["codes"], "codes", codeProblems),
    ...listProblems(raw["messages"], "messages", messageProblems),
    ...listProblems(raw["payments"], "payments", paymentProblems),
    ...listProblems(raw["records"], "records", (r, at) =>
      isObject(r) && r["change"] !== undefined
        ? requestProblems(r["change"], `${at}.change`)
        : [],
    ),
    ...listProblems(raw["keyboardPath"], "keyboardPath", (s, at) =>
      isObject(s) ? [] : [`${at} must be a step, such as { "open": "/" }`],
    ),
    ...(start === undefined || (isObject(start) && isText(start["command"]))
      ? []
      : ['start needs a "command"']),
    ...(supabase === undefined ||
    (isObject(supabase) && isText(supabase["url"]) && isText(supabase["key"]))
      ? []
      : ['supabase needs "url" and "key"']),
    ...(firebase === undefined ||
    (isObject(firebase) && isText(firebase["projectId"]))
      ? []
      : ['firebase needs a "projectId"']),
  ];
}

export function parseConfig(text: string): {
  config: StrangerConfig;
  problems: string[];
} {
  let raw: unknown;
  try {
    raw = withoutNotes(JSON.parse(text));
  } catch (e) {
    return {
      config: {},
      problems: [`not valid JSON: ${(e as Error).message}`],
    };
  }
  if (!isObject(raw)) return { config: {}, problems: ["not a JSON object"] };
  const problems = shapeProblems(raw);
  const config = { ...raw } as StrangerConfig;
  for (const key of ["private", "records", "admin"] as const)
    if (raw[key] !== undefined)
      config[key] = addresses(raw[key], key, problems);
  if (raw["pages"] !== undefined)
    config.pages = pagesOf(raw["pages"], problems);
  return { config, problems };
}

/** `<id of A's note>`: a blank `--init` left for the owner. */
export function hasBlank(value: unknown): boolean {
  if (typeof value === "string") return /<[^<>]+>/.test(value);
  if (Array.isArray(value)) return value.some(hasBlank);
  return isObject(value) && Object.values(value).some(hasBlank);
}

/**
 * `value` with `$NAME` replaced from the environment and `$UNIQUE` by a word no earlier run
 * used, which is how a change made by this run is recognised.
 */
export function fillIn<T>(
  value: T,
  env: NodeJS.ProcessEnv,
  unique = `stranger-${randomBytes(4).toString("hex")}`,
): T {
  const fill = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(fill);
    if (isObject(v))
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, fill(x)]),
      );
    if (typeof v !== "string") return v;
    const name = ENV_REF.exec(v)?.[1];
    if (name === undefined || name === "UNIQUE")
      return v.replaceAll("$UNIQUE", unique);
    const set = env[name];
    if (!set) throw new CantTry(`the environment variable ${name} is not set.`);
    return set;
  };
  return fill(value) as T;
}

export const isPageSignIn = (s: RequestSignIn | PageSignIn): s is PageSignIn =>
  "page" in s;
