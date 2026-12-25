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
}

export const hostRules = (
  owned: readonly string[],
  allowWrites: boolean,
): HostRules => ({
  owned: new Set(owned.map((h) => h.trim().toLowerCase())),
  allowWrites,
});

export const mayTouch = (rules: HostRules, url: URL): boolean =>
  isPrivateHost(url.hostname) ||
  rules.owned.has(url.hostname) ||
  rules.owned.has(url.host);

export const mayWrite = (rules: HostRules, url: URL): boolean =>
  isPrivateHost(url.hostname) || (mayTouch(rules, url) && rules.allowWrites);

export const needsOwnership = (host: string): string =>
  `${host} is not on this machine. If it is yours, add --i-own-this ${host}`;
