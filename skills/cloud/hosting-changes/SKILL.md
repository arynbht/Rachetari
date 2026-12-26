---
name: hosting-changes
description: Change where or how a project runs - hosting settings, Docker, infrastructure code, environments, storage, queues, scheduled jobs, permissions. Use on a card that edits deploy or infrastructure files. For CI pipelines use cicd/ci-cd-and-automation.
---

# Hosting changes

A mistake here takes down everything at once, costs money while nobody is looking, or
opens a door. Write the change as files in the repo, keep it small, and leave applying it
to the owner.

**Never from a card:** apply infrastructure (`terraform apply`, `wrangler deploy`,
`vercel --prod` and the like), change a live setting, create a paid resource, or read or
print a real secret. Prepare the change, and list what the owner has to run or click, in
order, under "For the owner" in your report.

## 1. Say what could go wrong

Write three lines in the card before you edit: what is running now, what happens to it
during the change, and how to go back. Watch for the edits that replace a thing instead of
updating it: renaming a database, a disk, a bucket or a region in infrastructure code
usually deletes the old one.

## 2. Rules

**Environments**
- Test and live use different databases, buckets, keys and accounts. A preview copy never
  points at live data.
- The same build goes to each environment; only settings differ.
- Preview and staging addresses ask for a sign-in, or send `X-Robots-Tag: noindex`.

**Settings and secrets**
- A secret lives in the host's secret store. The repo holds its name only, in
  `.env.example`, with a made-up value.
- The app checks its settings when it starts, and stops with the name of the missing one.
  It never prints the value.
- A variable the browser build can read (`NEXT_PUBLIC_`, `VITE_`, `PUBLIC_`) is public.

**Permissions**
- Each service gets its own key, which reaches only what it uses. No `*` for actions or
  resources, no owner or admin role for an app.
- Storage is private. A file is shared with a signed link that runs out.
- Databases and admin panels aren't open to the internet. An open port has a reason.

**Containers**
- A pinned base image, a small final stage, a user that isn't root, and a `.dockerignore`
  that leaves out `.env`, `.git` and `node_modules`.
- No secret in a build argument or a layer: anyone with the image can read both.

**Staying up**
- A health address answers only when the app can do its job. It gives no versions or
  settings away.
- The app finishes its open requests when told to stop.
- A scheduled job can run twice without harm, can't overlap itself, has a time limit, and
  tells someone when it fails.
- Every call to another service has a time limit.

**Money and loss**
- Set a ceiling on anything that grows by itself: instances, function time, log storage.
- Name the budget alert. If there is none, put it in "For the owner".
- Backups exist, live apart from the thing they back up, and have been restored once. A
  backup nobody has restored is a hope.

## 3. Going back

Say in the report how to undo this in one or two steps, and what can't be undone. Release
schema changes ahead of the code that needs them (`data/safe-migrations`), so the old
version still runs if you have to return to it.

## Prove it

Run what the repo already has; don't install a tool. Paste the results under "Evidence".

- **It parses:** `docker compose config -q`, `terraform fmt -check` and
  `terraform validate`, or the host's own offline check. For JSON or YAML, load the file
  with a parser the repo has.
- **It builds:** the production build command passes. `docker build .` too, if Docker is
  here.
- **It refuses to start blind:** start it with a required setting missing. It exits with a
  non-zero code and names the setting.
- **No secrets:** `git diff <base>...HEAD` has no key, token, password or private address.
  Each new variable is in `.env.example`.
- **No wide doors:** `rg -n '"\*"|0\.0\.0\.0/0|public-read|privileged' <files>` shows
  nothing, or each hit has its reason in the report.
- **Not checked here:** a plan against the real account, DNS, certificates and restores.
  Mark them `UNTESTED` and put them under "For the owner".
