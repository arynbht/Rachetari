import { jsonOf } from "./answers.js";
import type { Client, Visitor } from "./client.js";
import { fillIn, type RequestSignIn, type RequestSpec } from "./config.js";
import { firebaseProject } from "./hosts.js";
import { CantTry } from "./outcome.js";

export interface Cookie {
  name: string;
  value: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: "Strict" | "Lax" | "None" | undefined;
}

export interface Session extends Visitor {
  cookies: Cookie[];
  token?: string | undefined;
}

export function parseSetCookie(line: string): Cookie | undefined {
  const [pair = "", ...attributes] = line.split(";").map((s) => s.trim());
  const eq = pair.indexOf("=");
  if (eq < 1) return undefined;
  const has = (name: string) =>
    attributes.find((a) => a.toLowerCase().split("=")[0] === name);
  const sameSite = has("samesite")?.split("=")[1]?.toLowerCase();
  return {
    name: pair.slice(0, eq),
    value: pair.slice(eq + 1),
    httpOnly: !!has("httponly"),
    secure: !!has("secure"),
    sameSite:
      sameSite === "strict"
        ? "Strict"
        : sameSite === "lax"
          ? "Lax"
          : sameSite === "none"
            ? "None"
            : undefined,
  };
}

const cookieHeader = (cookies: readonly Cookie[]): Record<string, string> =>
  cookies.length === 0
    ? {}
    : { cookie: cookies.map((c) => `${c.name}=${c.value}`).join("; ") };

/** The Firebase project a token was made for, when it is a Firebase one. */
export function projectOfToken(token: string | undefined): string | undefined {
  try {
    const { iss, aud } = JSON.parse(
      Buffer.from(token?.split(".")[1] ?? "", "base64url").toString(),
    ) as { iss?: string; aud?: string };
    return iss === `https://securetoken.google.com/${aud}` ? aud : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A signed-in visitor. Its cookies only ever go to `hosts`, and its token there and to the
 * Firebase project it was made for.
 */
export function createSession(
  label: string,
  hosts: readonly string[],
  cookies: Cookie[],
  token?: string,
): Session {
  const project = projectOfToken(token);
  const takesToken = (url: URL) =>
    hosts.includes(url.host) ||
    (project !== undefined && firebaseProject(url) === project);
  return {
    label,
    cookies,
    token,
    shownHeader: token
      ? `Authorization: Bearer <${label}'s token>`
      : `Cookie: <${label}'s cookie>`,
    headersFor: (url) => ({
      ...(hosts.includes(url.host) ? cookieHeader(cookies) : {}),
      ...(token && takesToken(url) ? { authorization: `Bearer ${token}` } : {}),
    }),
  };
}

const contentOf = (spec: RequestSpec) =>
  spec.form
    ? {
        type: "application/x-www-form-urlencoded",
        body: new URLSearchParams(spec.form).toString(),
      }
    : spec.json === undefined
      ? undefined
      : { type: "application/json", body: JSON.stringify(spec.json) };

/** The parts of a request from stranger.json. The printed copy keeps `$NAME` for values. */
export function requestOf(
  spec: RequestSpec,
  base: URL,
  env: NodeJS.ProcessEnv,
  unique?: string,
) {
  const [method = "GET", address = "/"] = spec.request.split(" ");
  const content = contentOf(fillIn(spec, env, unique));
  return {
    method,
    url: new URL(address, base),
    headers: {
      ...(content ? { "content-type": content.type } : {}),
      ...fillIn(spec.headers ?? {}, env, unique),
    },
    ...(spec.headers ? { shownHeaders: spec.headers } : {}),
    ...(content
      ? { body: content.body, shownBody: contentOf(spec)?.body }
      : {}),
  };
}

const TOKEN_PLACES = [
  "access_token",
  "accessToken",
  "token",
  "idToken",
  "session.access_token",
  "data.token",
];

function textAt(value: unknown, path: string): string | undefined {
  let at = value;
  for (const key of path.split("."))
    at = (at as Record<string, unknown> | null | undefined)?.[key];
  return typeof at === "string" && at ? at : undefined;
}

export async function signInByRequest(
  client: Client,
  signIn: RequestSignIn,
  label: string,
  base: URL,
  env: NodeJS.ProcessEnv,
): Promise<Session> {
  const req = requestOf(signIn, base, env);
  const answer = await client.send({ ...req, changes: false });
  if (answer.status === 429)
    throw new CantTry(
      `${label} could not sign in: the site is limiting sign-ins (429). Wait a few minutes and run this again.`,
    );
  if (answer.status >= 400)
    throw new CantTry(
      `${label} could not sign in: ${req.url.pathname} answered ${answer.status}. Check the account and its password.`,
    );
  const cookies = answer.headers
    .getSetCookie()
    .flatMap((line) => parseSetCookie(line) ?? [])
    .filter((c) => c.value !== "");
  const json = jsonOf(answer);
  const places = signIn.tokenAt ? [signIn.tokenAt] : TOKEN_PLACES;
  const token =
    signIn.tokenAt || cookies.length === 0
      ? places.map((p) => textAt(json, p)).find((t) => t !== undefined)
      : undefined;
  if (cookies.length === 0 && !token)
    throw new CantTry(
      `${label} got neither a cookie nor a token from ${req.url.pathname}. If the token has another name, write it as "tokenAt".`,
    );
  return createSession(label, [base.host, req.url.host], cookies, token);
}
