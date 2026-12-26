import type { Answer } from "./client.js";

export const isOk = (a: Answer): boolean => a.status >= 200 && a.status < 300;

export function jsonOf(a: Answer): unknown {
  try {
    return JSON.parse(a.body);
  } catch {
    return undefined;
  }
}

const SIGN_IN_PATH = /log-?in|sign-?in|\/auth(\/|$)/i;

/** Got where it asked to go, give or take a slash at the end or a language in front. */
export const samePlace = (asked: URL, got: URL): boolean =>
  got.pathname.replace(/\/$/, "").endsWith(asked.pathname.replace(/\/$/, ""));

/** Busy or broken says nothing about who may come in. */
export const isNoAnswer = (a: Answer): boolean =>
  a.status === 429 || a.status >= 500;

/** Turned away: a 4xx, or sent somewhere else such as the sign-in page. */
export function isRefusal(asked: URL, a: Answer): boolean {
  if (isNoAnswer(a)) return false;
  if (a.status >= 300 && a.status < 500) return true;
  if (samePlace(asked, a.url)) return false;
  return isOk(a) || SIGN_IN_PATH.test(a.url.pathname);
}

/** Told to sign in first, by its status or by being sent to the sign-in page. */
export const mustSignIn = (a: Answer): boolean =>
  [401, 403].includes(a.status) ||
  (a.status >= 300 &&
    a.status < 400 &&
    SIGN_IN_PATH.test(a.headers.get("location") ?? ""));

const MIN_WORD = 3;

function jsonLeaves(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) for (const v of value) jsonLeaves(v, into);
  else if (typeof value === "object" && value !== null)
    for (const v of Object.values(value)) jsonLeaves(v, into);
  else if (typeof value === "string" || typeof value === "number") {
    const text = String(value).trim();
    if (text.length >= MIN_WORD) into.add(text);
  }
}

/** The pieces of text an answer holds: JSON values, or what a page shows between its tags. */
export function pieces(body: string): Set<string> {
  const found = new Set<string>();
  try {
    jsonLeaves(JSON.parse(body), found);
    return found;
  } catch {
    const shown = body
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
      .split(/<[^>]*>/);
    for (const part of shown) {
      const text = part.replace(/\s+/g, " ").trim();
      if (text.length >= MIN_WORD) found.add(text);
    }
    return found;
  }
}

export type Seen = "theirs" | "part" | "none" | "nothing to compare";

/**
 * Did `reader` get what `owner` got? Compares only the pieces that are the owner's alone:
 * not in `shared` (what the site shows anyone), and not the address itself, which an error
 * often repeats.
 */
export function compare(
  owner: Answer,
  reader: Answer,
  shared: readonly Answer[],
  shows?: string,
): Seen {
  if (shows) return reader.body.includes(shows) ? "theirs" : "none";
  const everyone = new Set(shared.flatMap((a) => [...pieces(a.body)]));
  const { href, pathname, searchParams } = owner.url;
  const address = [
    href,
    pathname.replaceAll("%20", " "),
    ...searchParams.values(),
  ].join(" ");
  const own = [...pieces(owner.body)].filter(
    (p) => !everyone.has(p) && !address.includes(p),
  );
  if (own.length === 0) return "nothing to compare";
  const got = pieces(reader.body);
  const share = own.filter((p) => got.has(p)).length / own.length;
  return share >= 0.5 ? "theirs" : share > 0 ? "part" : "none";
}

const withoutNoise = (a: Answer): string =>
  a.body
    .replaceAll(a.url.pathname, "")
    .replace(/nonce="[^"]*"/g, "")
    .trim();

/**
 * Many single-page apps answer 200 with the same page for every address. That page proves
 * nothing about the address asked for.
 */
export const isCatchAll = (a: Answer, nonsense: readonly Answer[]): boolean =>
  nonsense.some(
    (n) =>
      isOk(n) && (n.body === a.body || withoutNoise(n) === withoutNoise(a)),
  );

/** The same, for an answer whose body wasn't kept: a page where there should be data. */
export const isJustThePage = (
  a: Answer,
  nonsense: readonly Answer[],
): boolean =>
  isOk(a) &&
  /text\/html/i.test(a.headers.get("content-type") ?? "") &&
  nonsense.some(isOk);
