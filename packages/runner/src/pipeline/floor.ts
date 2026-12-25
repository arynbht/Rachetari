import type { Role } from "./types.js";

/**
 * The safety floor: problems that block a merge in every project, whatever the card says
 * and however small the change. The reviewer names the rule's id and the line; it needs no
 * failing test, because none exists for most of these. The `sec.` ids are the "floor"
 * rows of `kit/setup/attacks.md`, which says how each one is used against an app.
 */
export const FLOOR = {
  "sec.secrets.browser": "a secret key in code the browser gets",
  "sec.secrets.repo": "a password, key or token written in a file git keeps",
  "sec.exposed.debug":
    "a debug, admin or API-docs route left open, or an error that shows the caller a stack trace, query or file path",
  "sec.db.open":
    "a table the browser can reach without row-level rules, or a rule that lets anyone in on private data (`using (true)`, open Firebase rules)",
  "sec.storage.open":
    "private files in a public bucket or at an address anyone can guess",
  "sec.auth.missing":
    "a route that reads or changes private data, or spends money, without checking the session on the server",
  "sec.access.records":
    "a record read or changed by an id from the request without limiting it to the signed-in person or organisation",
  "sec.access.role":
    "an admin or owner action that does not check the role on the server",
  "sec.access.fields":
    "a request body saved whole, so the caller can set fields such as role, owner, price or paid",
  "sec.inject.sql":
    "request text joined into a database query, sort or column name",
  "sec.inject.command":
    "request text reaching a shell, `eval` or a template's source",
  "sec.inject.html":
    "someone's text put into a page as HTML without cleaning it, or an uploaded SVG or HTML file served inline",
  "sec.csrf":
    "a change made by GET, or a cookie-signed change with neither `SameSite` nor a token or origin check",
  "sec.cors":
    "any origin allowed together with credentials, or the caller's origin echoed back",
  "sec.redirect":
    "a redirect to an address taken from the request without a list of allowed places",
  "sec.path":
    "a file path built from the request without checking where it ends up",
  "sec.upload": "an upload with no limit on type or size",
  "sec.password":
    "passwords stored in plain text or with a fast hash (MD5, SHA-1, plain SHA-256)",
  "sec.reset":
    "a reset or sign-in link that is guessable, reusable, never expires, or takes its host from the request",
  "sec.session":
    "a session cookie without `HttpOnly` and `Secure`, or a session that outlives sign-out",
  "sec.token":
    "a JWT read without verifying its signature, or verified with an algorithm the token picks or a secret written in the code",
  "sec.rate":
    "sign-in, code, reset or sign-up routes that this change adds with no limit on tries anywhere",
  "sec.webhook":
    "a payment or other webhook acted on without checking its signature, or acted on again when it is repeated",
  "sec.price":
    "an amount, price or discount taken from the request instead of worked out on the server",
  "sec.data.extra":
    "an answer that carries a password hash, a token or another person's private fields",
  "sec.logs.private":
    "passwords, tokens, email or IP addresses or other personal data written to a log",
  "sec.cache.private":
    "a signed-in person's answer that a shared cache may keep",
  "sec.ssrf":
    "the server fetching an address from the request without refusing private ones",
  "sec.race":
    "a balance, stock, coupon or one-time code checked and then changed in two steps with nothing in the database to stop a second request",
  "sec.logic":
    "a paid or final step that does not check on the server that the earlier step happened",
  "sec.oauth":
    "a sign-in through another service without `state` or PKCE, or accounts joined by an unverified email",
  "sec.deserialize":
    "request data loaded with a format that can run code (pickle, `yaml.load`, `node-serialize`)",
  "sec.prototype":
    "request data deep-merged into an object without refusing `__proto__`",
  "sec.regex":
    "a pattern with nested repeats run on request text of any length",
  "sec.xml": "XML from outside parsed with external entities on",
  "sec.supply.install": "a new package that the card does not name",
  "sec.supply.ci":
    "a workflow that runs a pull request's code with secrets or a write token, or an action not pinned to a commit",
  "sec.ai.prompt":
    "a model given text from outside together with tools that can do what the signed-in person can't",
  "sec.ai.output":
    "a model's answer run as code, a query or HTML without checking it",
  "sec.ai.spend":
    "a route that calls a paid model or service with no sign-in or no limit per person",
  "privacy.consent":
    "analytics, ads, tracking or any cookie that isn't strictly needed loaded before the visitor agrees",
  "privacy.sharing":
    "personal data sent to an outside service the card does not name",
  "legal.messages":
    "marketing email or text messages without opt-in and a working way to stop them",
  "legal.charge":
    "a repeating charge whose price and renewal aren't shown before paying, or that can't be cancelled online",
  "legal.fake":
    "invented reviews, customers, counts or deadlines shown as real, or consent that is ticked for the person",
  "a11y.keyboard":
    "a control that works with a mouse but can't be reached or used with a keyboard",
  "a11y.name":
    "a field, button, link or meaningful image with no name a screen reader can say",
  "a11y.contrast":
    "text whose colours in this change fall under 4.5:1 (3:1 for large text), measured, not guessed; disabled controls don't count",
  "a11y.focus": "the focus outline removed with nothing visible in its place",
} as const satisfies Record<string, string>;

export type FloorRule = keyof typeof FLOOR;

export const isFloorRule = (id: unknown): id is FloorRule =>
  typeof id === "string" && Object.hasOwn(FLOOR, id);

/**
 * What the runner adds to every reviewer's instructions. It lives here and not in the
 * role file, so a project set up before the floor existed has it too.
 */
export const floorText = (): string =>
  [
    "## The safety floor",
    "",
    "Look for each of these in the change, whatever the card asks for. They always block: report each one as a finding with `severity` `blocking`, `where` (`path:line`) and `rule` set to its id. `evidence` can be the line itself; no failing test is needed. Put a rule's id only on a finding that is that problem.",
    "",
    "- Count what this change adds, or what it newly makes reachable. An older problem the change doesn't touch is a note without a `rule`.",
    "- Follow the code first: a check in middleware, a wrapper or the database counts. If you can't see whether it is there, say so in a note without a `rule`.",
    "- Test files, examples and tools only the developer runs don't count, except for real secrets.",
    "- If the owner's answer in the brief accepts one of these, make it a note without a `rule`.",
    "",
    ...Object.entries(FLOOR).map(([id, what]) => `- \`${id}\`: ${what}.`),
  ].join("\n");

/** A role's instructions, with the floor added for the reviewer. */
export const withFloor = (role: Role, text: string): string =>
  role === "reviewer" ? `${text}\n\n${floorText()}` : text;

/** Key formats that are secret by their shape alone; public keys (`pk_`, `AIza`) are left out. */
const SECRETS: ReadonlyArray<readonly [string, RegExp]> = [
  [
    "a private key",
    /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\s*(?:\\n)?[A-Za-z0-9+/]{20}/,
  ],
  ["a private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----$/],
  ["an AWS key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  [
    "a GitHub token",
    /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50})/,
  ],
  ["a Stripe secret key", /\b[sr]k_live_[A-Za-z0-9]{20}/],
  ["a Stripe webhook secret", /\bwhsec_[A-Za-z0-9]{32}/],
  ["an Anthropic key", /\bsk-ant-[A-Za-z0-9_-]{30}/],
  ["an OpenAI key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{40}/],
  ["a Slack token", /\bxox[abprs]-[A-Za-z0-9-]{20}/],
  ["a SendGrid key", /\bSG\.[A-Za-z0-9_-]{20}\.[A-Za-z0-9_-]{20}/],
  ["a Supabase secret key", /\bsb_secret_[A-Za-z0-9_-]{20}/],
  [
    "a password in a database address",
    /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|libsql):\/\/[^\s:/@"'`$<{]+:[^\s@"'`$<{]{6,}@(?!localhost|127\.)/,
  ],
];

/** A JWT whose role is Supabase's `service_role`, which skips every database rule. */
const isServiceRole = (line: string): boolean =>
  (line.match(/\beyJ[\w-]+\.eyJ[\w-]+/g) ?? []).some((jwt) =>
    Buffer.from(jwt.split(".")[1] ?? "", "base64url")
      .toString("utf8")
      .includes('"service_role"'),
  );

/** A made-up value in docs and tests: it says so, or repeats one character. */
const PLACEHOLDER = /example|placeholder|your[-_]|changeme|(.)\1{7}/i;

/** What kind of secret a line holds, or undefined. Never returns the secret. */
export const secretIn = (line: string): string | undefined =>
  isServiceRole(line)
    ? "a Supabase service-role key"
    : SECRETS.find(([, shape]) => {
        const hit = shape.exec(line)?.[0];
        return hit !== undefined && !PLACEHOLDER.test(hit);
      })?.[0];
