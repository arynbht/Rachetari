import { type HostRules, mayTouch, mayWrite, needsOwnership } from "./hosts.js";
import { CantTry } from "./outcome.js";

export const REQUEST_LIMIT = 600;
const TIMEOUT_MS = 10_000;
const BODY_LIMIT = 4 * 1024 * 1024;

/** Whoever a request is made as: what their browser would send along. */
export interface Visitor {
  /** How the report names them, such as `account B`. */
  label: string;
  headersFor(url: URL): Record<string, string>;
  /** The header to print, naming what goes in it instead of holding it. */
  shownHeader: string;
}

export interface Send {
  url: URL;
  method?: string;
  as?: Visitor | undefined;
  headers?: Record<string, string>;
  body?: string;
  /** The body and headers to print instead, when the real ones hold a secret. */
  shownBody?: string | undefined;
  shownHeaders?: Record<string, string>;
  /**
   * Whether it needs leave to change things on a public address. Said when the method
   * doesn't tell: signing in is a POST that changes nothing, a burst of GETs costs money.
   */
  changes?: boolean;
  /** Stop once the headers are in: for answers that stream or cost money. */
  headersOnly?: boolean;
}

export interface Answer {
  status: number;
  headers: Headers;
  body: string;
  /** Where it ended up, after any redirect that was followed. */
  url: URL;
  repeat: string;
}

export interface Client {
  rules: HostRules;
  /** One request, redirects not followed. */
  send(req: Send): Promise<Answer>;
  /** Opens an address as a browser would, following redirects that stay on the site. */
  open(
    url: URL,
    as?: Visitor,
    headers?: Record<string, string>,
  ): Promise<Answer>;
  sent(): number;
}

/** Quoted for a shell, with `$NAME` left for the shell to fill in from the environment. */
const quoted = (s: string): string =>
  `'${s
    .replaceAll("'", `'\\''`)
    .replaceAll("$UNIQUE", "again")
    .replace(/\$[A-Z][A-Z0-9_]*/g, (name) => `'"${name}"'`)}'`;

function asCurl(req: Send, method: string): string {
  const headers = { ...req.headers, ...req.shownHeaders };
  return [
    "curl -i",
    ...(method === "GET" ? [] : [`-X ${method}`]),
    ...Object.entries(headers).map(([k, v]) => `-H ${quoted(`${k}: ${v}`)}`),
    ...(req.as ? [`-H ${quoted(req.as.shownHeader)}`] : []),
    ...(req.body === undefined
      ? []
      : [`--data ${quoted(req.shownBody ?? req.body)}`]),
    quoted(req.url.href),
  ].join(" ");
}

async function readUpTo(res: Response, limit: number): Promise<string> {
  if (!res.body) return "";
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body) {
    parts.push(part as Uint8Array);
    size += (part as Uint8Array).length;
    if (size >= limit) break;
  }
  return Buffer.concat(parts).toString("utf8");
}

function whyNot(e: unknown, url: URL): string {
  const err = e as Error & { cause?: { code?: string } };
  return err.name === "TimeoutError"
    ? `${url.host} did not answer within ${TIMEOUT_MS / 1000} seconds.`
    : `${url.host} could not be reached (${err.cause?.code ?? err.message}).`;
}

function refuseUnsafe(rules: HostRules, req: Send, method: string): void {
  const { url } = req;
  if (method === "DELETE") throw new CantTry("this test never deletes.");
  if (!mayTouch(rules, url)) throw new CantTry(`${needsOwnership(url.host)}.`);
  const changes = req.changes ?? !["GET", "HEAD", "OPTIONS"].includes(method);
  if (changes && !mayWrite(rules, url))
    throw new CantTry(
      `it would change something on ${url.host}, a public address; add --allow-writes to let it.`,
    );
}

/**
 * Every request of the run goes through here, so the limits hold everywhere: only hosts
 * the owner named, no DELETE, a time limit each and a total for the run.
 */
export function createClient(
  rules: HostRules,
  fetchImpl: typeof fetch = fetch,
  limit = REQUEST_LIMIT,
): Client {
  let sent = 0;
  const send = async (req: Send): Promise<Answer> => {
    const method = req.method ?? "GET";
    refuseUnsafe(rules, req, method);
    if (sent >= limit)
      throw new CantTry(`the limit of ${limit} requests was reached.`);
    sent += 1;
    try {
      const res = await fetchImpl(req.url, {
        method,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          "user-agent": "rachetari-stranger",
          // A browser sends this with every change; frameworks refuse one without it.
          ...(method === "GET" ? {} : { origin: req.url.origin }),
          ...req.as?.headersFor(req.url),
          ...req.headers,
        },
        ...(req.body === undefined ? {} : { body: req.body }),
      });
      const body = req.headersOnly ? "" : await readUpTo(res, BODY_LIMIT);
      if (req.headersOnly) await res.body?.cancel();
      return {
        status: res.status,
        headers: res.headers,
        body,
        url: req.url,
        repeat: asCurl(req, method),
      };
    } catch (e) {
      throw new CantTry(whyNot(e, req.url));
    }
  };
  const open: Client["open"] = async (start, as, headers) => {
    let url = start;
    for (let hops = 0; ; hops++) {
      const answer = await send({ url, as, ...(headers ? { headers } : {}) });
      const to = answer.headers.get("location");
      if (answer.status < 300 || answer.status > 399 || !to || hops === 4)
        return answer;
      const next = new URL(to, url);
      if (next.origin !== url.origin) return answer;
      url = next;
    }
  };
  return { rules, send, open, sent: () => sent };
}
