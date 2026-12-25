# How someone would break in

What a penetration tester would try on a project, from the first ten minutes to the slow,
patient work. `/setup` writes the lines that apply into `CHECKLIST.md`. The last column
says what looks for each one:

- **floor**: the runner's reviewer looks for it in every card, and it always blocks the
  merge (`packages/runner/src/pipeline/floor.ts`).
- **scan**: a scan in the project's CI: gitleaks for secrets, the package audit, and the
  code scan (`templates/semgrep.yml`).
- **stranger**: `rachetari stranger` tries it on the running app before launch.
- **person**: no tool here can settle it. A person looks, and `CHECKLIST.md` keeps asking.

Only ever try these on a project you own or have written permission to test.

## Basic: the first ten minutes, no account needed

| Id | What they try | What stops it | Looked for by |
| --- | --- | --- | --- |
| `sec.secrets.browser` | Read the page's JavaScript for keys and tokens | Secret keys stay on the server; the browser only gets public ones | floor, scan, stranger |
| `sec.secrets.repo` | Search the repo and its history for keys | No secret in git; a leaked one is replaced, not just deleted | floor, scan |
| `sec.exposed.files` | Open `/.env`, `/.git/config`, backups, logs, database dumps | They are never served | stranger |
| `sec.exposed.sourcemaps` | Download source maps to read the original code | Source maps are not public in production | stranger |
| `sec.exposed.debug` | Open admin, debug, API-docs and health pages; force an error to read its stack trace | Closed or behind sign-in; errors say nothing about the inside | floor, stranger |
| `sec.db.open` | Use the public database key from the page to read and write tables directly (Supabase, Firebase) | Row-level rules on every table, tested as a stranger; never `using (true)` on private data | floor, stranger, person |
| `sec.storage.open` | List or guess files in public storage buckets | Private buckets; signed links that run out | floor, stranger, person |
| `sec.auth.missing` | Call the API without signing in | Every private route checks the session on the server, not only in the page | floor, stranger |
| `sec.defaults` | Try default passwords and test accounts | None exist in production | person |
| `sec.transport` | Read or change traffic on plain HTTP | HTTPS everywhere, with HSTS | stranger |
| `sec.headers` | Load the site in a hidden frame; run a script it never sent | `Content-Security-Policy`, `frame-ancestors`, `nosniff`, `Referrer-Policy` | stranger |
| `sec.packages.known` | Look up the versions in use for published holes | No high or critical hole in a package that ships | scan |

## Intermediate: with one or two ordinary accounts

| Id | What they try | What stops it | Looked for by |
| --- | --- | --- | --- |
| `sec.access.records` | Change an id in the address to open someone else's record | Every read and write is limited to the signed-in person or organisation | floor, stranger |
| `sec.access.role` | Call admin routes as an ordinary user | The role is checked on the server for each action | floor, stranger |
| `sec.access.fields` | Send extra fields (`role`, `orgId`, `price`, `paid`) when saving | Only named fields are accepted | floor |
| `sec.inject.sql` | Put database code in a search box, a filter or a sort order | Bound parameters; sort and column names from a fixed list | floor, scan |
| `sec.inject.command` | Put shell or template code in a name that reaches a command, `eval` or a template | No user text in a shell, `eval` or template source | floor, scan |
| `sec.inject.html` | Save a script in a name, a note or an SVG and wait for someone to view it | Text is shown as text; rich text is cleaned; SVG is not served inline | floor, scan |
| `sec.csrf` | Make a signed-in visitor's browser send a change from another site | `SameSite` cookies plus a token or an origin check; no change on GET | floor, stranger |
| `sec.cors` | Read a signed-in visitor's data from another site | Named origins only; never echo the caller's origin with credentials | floor, stranger |
| `sec.redirect` | Send people through your link to a fake sign-in page | Redirects go to known places only | floor |
| `sec.path` | Use `../` in a file name to read or overwrite other files | The server names the file; the final path is checked | floor, scan |
| `sec.upload` | Upload a page, a script, a huge file or a zip that explodes | Type, size and count limits; served from another domain or as a download | floor |
| `sec.password` | Try leaked passwords; read a stolen database | Slow salted hashes (argon2id, scrypt, bcrypt); leaked passwords refused | floor, person |
| `sec.reset` | Guess, reuse or redirect a reset link; learn who has an account | Random, single-use, short-lived; the same answer either way; the link's host is fixed | floor |
| `sec.session` | Steal or reuse a session; keep using it after sign-out | `HttpOnly`, `Secure`; a new session at sign-in; ended at sign-out and password change | floor, stranger |
| `sec.token` | Forge a JWT (`none`, a guessed secret, the wrong audience) | The algorithm is fixed, the secret is strong; signature, expiry and audience are checked | floor, scan |
| `sec.rate` | Try thousands of passwords, codes or sign-ups | Limits per account and per address on sign-in, codes, sign-up, email and anything that costs money | floor, stranger |
| `sec.webhook` | Post a fake "payment succeeded" | The signature is checked on the raw body; a repeat does nothing | floor, stranger |
| `sec.price` | Change the price, quantity, currency or discount in the request | The server works out every amount | floor |
| `sec.data.extra` | Read fields the page never shows in the API's answers | Answers name their fields; no password hash, token or other people's data | floor, stranger |
| `sec.logs.private` | Read passwords, tokens and personal data in the logs | They are never logged | floor, scan |
| `sec.cache.private` | Get someone else's page from a shared cache | Signed-in answers are `private, no-store` | floor, stranger |

## Advanced: patient and aimed at you

| Id | What they try | What stops it | Looked for by |
| --- | --- | --- | --- |
| `sec.ssrf` | Make the server fetch an inside address (cloud metadata, `localhost`) | Known hosts only; private addresses refused after the name is resolved and on every redirect | floor, scan |
| `sec.race` | Send the same request twenty times at once to spend a balance or coupon twice | A transaction or a unique rule in the database, not a check before the write | floor, person |
| `sec.logic` | Skip a step: ship before paying, refund twice, a negative quantity | Each step checks the state on the server | floor, person |
| `sec.oauth` | Link their sign-in to your account; steal the code | `state` and PKCE, exact redirect addresses; a match by email only when it is verified | floor, person |
| `sec.mfa` | Go around the second factor through reset, an old session or the API | Every way in asks for it; admins must have it | person |
| `sec.deserialize` | Send an object that runs code when loaded | Plain data formats, checked against a schema | floor, scan |
| `sec.prototype` | Send `__proto__` to change how every object behaves | Input checked against a schema before it is merged | floor, scan |
| `sec.regex` | Send text that makes a pattern run for minutes | Simple patterns and a length limit | floor, scan |
| `sec.xml` | Send XML that reads files | Outside entities are off | floor, scan |
| `sec.smuggle` | Make the proxy and the server disagree on where a request ends | A maintained proxy and server; no hand-written HTTP parsing | person |
| `sec.subdomain` | Take over a forgotten subdomain | DNS lists only what is in use | person |
| `sec.email.spoof` | Send email as you | SPF, DKIM and DMARC | person |
| `sec.supply.install` | Publish a package with a name you nearly use, or one that runs on install | Lockfile, pinned versions, install scripts off, new packages looked up first | floor |
| `sec.supply.ci` | Run their code in your CI through a pull request or an action | Actions pinned by commit; read-only tokens; no secrets for pull requests from forks | floor, scan |
| `sec.cloud.keys` | Use one leaked key to reach everything | Each key reaches one thing; keys are replaced on a schedule | person |
| `sec.ai.prompt` | Hide instructions for your AI in a page, a file or a message | The model's text is data; it can do nothing the signed-in person can't | floor, person |
| `sec.ai.output` | Get the AI to write a script or a command that your app then runs | Its output is cleaned and checked like a stranger's | floor |
| `sec.ai.spend` | Run up your AI bill | Sign-in, limits per person, a length limit and a monthly cap | floor, stranger |
| `sec.detect` | Stay inside unnoticed | Sign-ins, permission changes and exports are recorded, and someone is told | person |
| `sec.recover` | Delete or encrypt your data | Backups they can't reach, and a restore that has been tried | person |
| `sec.people` | Ask you, or your support, nicely | Support can't change an email or a second factor on a request alone | person |
