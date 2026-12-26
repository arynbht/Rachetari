import { isIPv4 } from "node:net";

/** Only this machine and home or office networks. Any other name could be someone else's. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1" || /^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (!isIPv4(host)) return false;
  const [a = 0, b = 0] = host.split(".").map(Number);
  return (
    a === 127 ||
    a === 10 ||
    (a === 192 && b === 168) ||
    (a === 172 && b >= 16 && b <= 31) ||
    host === "0.0.0.0"
  );
}

/** Which hosts this run may touch, and which it may also change things on. */
export interface HostRules {
  owned: ReadonlySet<string>;
  allowWrites: boolean;
  /** The variable that ties the app to a database off this machine, when one does. */
  liveDatabase?: string | undefined;
}

const DATABASE =
  /^(libsql|postgres(ql)?|mysql|mariadb|mongodb(\+srv)?|rediss?):$/;
const HOSTED = /\.(supabase\.co|turso\.io)$/;
const REALTIME_DATABASE = /\.(firebaseio\.com|firebasedatabase\.app)$/;
const FIREBASE_PROJECT = /FIREBASE_PROJECT_ID$/;

const emulated = (env: NodeJS.ProcessEnv, name: string): boolean => {
  const address = `http://${env[name]}`;
  return (
    !!env[name] &&
    URL.canParse(address) &&
    isPrivateHost(new URL(address).hostname)
  );
};

/**
 * An app on localhost can still read and write a live database. The name of the first
 * variable that says so; a host without a dot is a container's name on this machine. A
 * Firebase project is live unless an emulator stands in for it or its name starts with
 * `demo-`, which Google keeps for projects that don't exist.
 */
export function liveDatabase(env: NodeJS.ProcessEnv): string | undefined {
  return Object.keys(env).find((name) => {
    const value = env[name] ?? "";
    if (FIREBASE_PROJECT.test(name))
      return (
        value !== "" &&
        !value.startsWith("demo-") &&
        !emulated(env, "FIRESTORE_EMULATOR_HOST")
      );
    if (!URL.canParse(value)) return false;
    const { protocol, hostname } = new URL(value);
    if (REALTIME_DATABASE.test(hostname))
      return !emulated(env, "FIREBASE_DATABASE_EMULATOR_HOST");
    if (!DATABASE.test(protocol)) return HOSTED.test(hostname);
    return hostname.includes(".") && !isPrivateHost(hostname);
  });
}

export const hostRules = (
  owned: readonly string[],
  allowWrites: boolean,
  database?: string,
): HostRules => ({
  owned: new Set(owned.map((h) => h.trim().toLowerCase())),
  allowWrites,
  liveDatabase: database,
});

/** Google serves every Firebase project from these hosts; the path says which one. */
const PROJECT_IN_PATH = new Map([
  ["firestore.googleapis.com", /^\/v1\/projects\/([^/]+)\//],
  [
    "firebasestorage.googleapis.com",
    /^\/v0\/b\/([^/]+?)(?:\.appspot\.com|\.firebasestorage\.app)?\//,
  ],
]);

/** The Firebase project (or a bucket with its own name) an address belongs to. */
export function firebaseProject(url: URL): string | undefined {
  const shapes = isPrivateHost(url.hostname)
    ? [...PROJECT_IN_PATH.values()]
    : [PROJECT_IN_PATH.get(url.hostname)];
  return shapes.map((s) => s?.exec(url.pathname)?.[1]).find(Boolean);
}

/** On a host many projects share, owning means owning the project, never the host. */
export function mayTouch(rules: HostRules, url: URL): boolean {
  if (isPrivateHost(url.hostname)) return true;
  if (PROJECT_IN_PATH.has(url.hostname))
    return rules.owned.has(firebaseProject(url) ?? "");
  return rules.owned.has(url.hostname) || rules.owned.has(url.host);
}

export const mayWrite = (rules: HostRules, url: URL): boolean =>
  rules.allowWrites
    ? mayTouch(rules, url)
    : isPrivateHost(url.hostname) && !rules.liveDatabase;

/** Why it may not change anything there. */
export const needsWrites = (rules: HostRules, url: URL): string =>
  isPrivateHost(url.hostname)
    ? `${rules.liveDatabase} points at a database that is not on this machine, and this could change what is in it; use a throwaway database, or add --allow-writes to let it.`
    : `it would change something on ${url.host}, a public address; add --allow-writes to let it.`;

export function needsOwnership(url: URL): string {
  const project = firebaseProject(url);
  return `${project ? `The Firebase project ${project}` : url.host} is not on this machine. If it is yours, add --i-own-this ${project ?? url.host}`;
}
