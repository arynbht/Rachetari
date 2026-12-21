import { execFile } from "node:child_process";
import { resolve } from "node:path";

/** One commit read from `git log`. */
export interface LogCommit {
  sha: string;
  parents: number;
  subject: string;
  body: string;
}

export interface ChangelogPr {
  number: number;
  title: string;
}

export interface ChangelogCard {
  id: string;
  /** Subject of the first commit that carried the trailer. */
  subject: string;
}

export interface Changelog {
  prs: ChangelogPr[];
  cards: ChangelogCard[];
  /** Commits in the range that are in neither list. */
  otherCommits: number;
}

const FIELD = "\u001f";
const RECORD = "\u001e";

/** The `--format` that `parseLog` reads. */
export const LOG_FORMAT = `%H${FIELD}%P${FIELD}%s${FIELD}%b${RECORD}`;

/** Pure: parse `git log --format=LOG_FORMAT` output. */
export function parseLog(raw: string): LogCommit[] {
  return raw
    .split(RECORD)
    .map((r) => r.replace(/^\s+/, ""))
    .filter((r) => r.length > 0)
    .map((r) => {
      const [sha = "", parents = "", subject = "", body = ""] = r.split(FIELD);
      return {
        sha,
        parents: parents.split(" ").filter(Boolean).length,
        subject,
        body: body.trim(),
      };
    });
}

function cardIdOf(body: string): string | undefined {
  const explicit = /^Card id:[ \t]*(\S+)[ \t]*$/m.exec(body);
  if (explicit?.[1]) return explicit[1];
  const path = /^Card:[ \t]*(\S+)[ \t]*$/m.exec(body)?.[1];
  if (!path) return undefined;
  const leaf = path.split(/[\\/]/).pop() ?? path;
  return leaf.replace(/\.md$/i, "") || undefined;
}

/**
 * Pure: the changelog for the commits `develop` has and `staging` lacks.
 * Pull requests come from merge commit subjects ("Merge pull request #N from x/y",
 * with the title on the first body line) and squash subjects ("Title (#N)").
 * Cards come from `Card:` / `Card id:` trailers. Order is oldest first, no repeats.
 */
export function buildChangelog(commits: LogCommit[]): Changelog {
  const prs = new Map<number, ChangelogPr>();
  const cards = new Map<string, ChangelogCard>();
  let other = 0;
  for (const c of [...commits].reverse()) {
    let used = false;
    const merge = /^Merge pull request #(\d+)\b/.exec(c.subject);
    const squash = /^(.*\S)\s+\(#(\d+)\)$/.exec(c.subject);
    if (merge?.[1]) {
      const n = Number(merge[1]);
      const title = c.body.split("\n")[0]?.trim() || c.subject;
      if (!prs.has(n)) prs.set(n, { number: n, title });
      used = true;
    } else if (squash?.[1] && squash[2]) {
      const n = Number(squash[2]);
      if (!prs.has(n)) prs.set(n, { number: n, title: squash[1] });
      used = true;
    }
    const id = cardIdOf(c.body);
    if (id) {
      if (!cards.has(id)) cards.set(id, { id, subject: c.subject });
      used = true;
    }
    if (!used && c.parents < 2) other += 1;
  }
  return {
    prs: [...prs.values()],
    cards: [...cards.values()],
    otherCommits: other,
  };
}

/** Pure: the PR body for develop -> staging. */
export function renderChangelog(log: Changelog): string {
  const lines = ["## Release: develop -> staging", ""];
  lines.push("### Pull requests", "");
  lines.push(
    ...(log.prs.length
      ? log.prs.map((p) => `- #${p.number} ${p.title}`)
      : ["- none"]),
  );
  lines.push("", "### Cards", "");
  lines.push(
    ...(log.cards.length
      ? log.cards.map((c) => `- ${c.id}: ${c.subject}`)
      : ["- none"]),
  );
  if (log.otherCommits > 0) {
    lines.push("", `${log.otherCommits} other commit(s) without a PR or card.`);
  }
  lines.push(
    "",
    "Merge this PR yourself once staging CI is green. Then merge staging -> main and tag the release (`rachetari release --tag`).",
  );
  return lines.join("\n");
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Pure: `vYYYY.MM.DD` (UTC), or that with `-2`, `-3`... when a tag of that name exists. */
export function nextTagName(date: Date, existing: readonly string[]): string {
  const base = `v${date.getUTCFullYear()}.${pad(date.getUTCMonth() + 1)}.${pad(date.getUTCDate())}`;
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  }
}

/** Pure: the commands the owner runs after merging staging -> main. */
export function tagCommands(tag: string): string[] {
  return [
    "git fetch origin main",
    "git switch main && git pull --ff-only origin main",
    `git tag -a ${tag} -m "Release ${tag}"`,
    `git push origin ${tag}`,
  ];
}

/** What the command reads from the repo. Injected so tests use fakes. */
export interface ReleaseGit {
  /** Update remote refs only; never pushes. */
  fetch(): Promise<void>;
  hasRemoteBranch(name: string): Promise<boolean>;
  /** `git log` output in LOG_FORMAT for `range`. */
  log(range: string): Promise<string>;
  tags(): Promise<string[]>;
}

export interface PrRequest {
  base: string;
  head: string;
  title: string;
  body: string;
}

/** Opens the PR and returns its URL. It must never merge. */
export interface PrOpener {
  open(req: PrRequest): Promise<string>;
}

export interface ReleaseDeps {
  git: ReleaseGit;
  opener: PrOpener;
  now: () => Date;
  out: (line: string) => void;
  err: (line: string) => void;
}

export interface ReleaseFlags {
  open?: boolean;
  tag?: boolean;
}

export const RELEASE_TITLE = "Release: develop -> staging";

const NO_STAGING =
  "rachetari release: origin has no `staging` branch. Run /setup in this repo: " +
  "with `branches.staging: true` in rachetari.json (the default) it creates `staging` from `main`.";

/** `rachetari release`: dry run by default; `--open` opens the PR; `--tag` prints tag steps. */
export async function runRelease(
  flags: ReleaseFlags,
  deps: ReleaseDeps,
): Promise<number> {
  const { git, out, err } = deps;
  try {
    if (flags.tag) {
      if (flags.open) {
        err(
          "rachetari release: --tag only prints; do not combine with --open.",
        );
        return 1;
      }
      await git.fetch();
      const tag = nextTagName(deps.now(), await git.tags());
      out(`Tag: ${tag}`);
      out(
        "This command creates and pushes nothing. After you merge staging -> main, run:",
      );
      for (const c of tagCommands(tag)) out(`  ${c}`);
      return 0;
    }

    await git.fetch();
    if (!(await git.hasRemoteBranch("staging"))) {
      err(NO_STAGING);
      return 1;
    }
    if (!(await git.hasRemoteBranch("develop"))) {
      err("rachetari release: origin has no `develop` branch. Run /setup.");
      return 1;
    }
    const commits = parseLog(await git.log("origin/staging..origin/develop"));
    if (commits.length === 0) {
      err(
        "rachetari release: develop has nothing staging lacks; no release to open.",
      );
      return 1;
    }
    const body = renderChangelog(buildChangelog(commits));
    if (!flags.open) {
      out("Dry run: no PR opened. Pass --open to open it.");
      out(`Base: staging  Head: develop  Title: ${RELEASE_TITLE}`);
      out("");
      out(body);
      return 0;
    }
    const url = await deps.opener.open({
      base: "staging",
      head: "develop",
      title: RELEASE_TITLE,
      body,
    });
    out(`Opened ${url}`);
    out("Not merged. You merge it after staging CI is green.");
    return 0;
  } catch (e) {
    err(`rachetari release: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

const GIT_LIMIT_MS = 60_000;
const GH_LIMIT_MS = 60_000;

function runCmd(
  cmd: string,
  args: string[],
  cwd: string,
  timeout: number,
): Promise<string> {
  return new Promise((ok, fail) => {
    execFile(
      cmd,
      args,
      {
        cwd,
        timeout,
        maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
      (error, stdout, stderr) => {
        if (error) {
          const why = error.killed
            ? `${cmd} timed out after ${timeout / 1000} s`
            : `${cmd} ${args[0] ?? ""} failed: ${String(stderr).trim() || error.message}`;
          fail(new Error(why));
        } else ok(String(stdout));
      },
    );
  });
}

/** Real git, read-only apart from updating remote-tracking refs and tags. */
export function realGit(repo: string): ReleaseGit {
  const git = (args: string[]) => runCmd("git", args, repo, GIT_LIMIT_MS);
  return {
    fetch: async () => {
      await git(["fetch", "--quiet", "--tags", "origin"]);
    },
    hasRemoteBranch: async (name) => {
      try {
        await git([
          "rev-parse",
          "--verify",
          "--quiet",
          `refs/remotes/origin/${name}`,
        ]);
        return true;
      } catch {
        return false;
      }
    },
    log: (range) => git(["log", `--format=${LOG_FORMAT}`, range]),
    tags: async () =>
      (await git(["tag", "--list", "v*"]))
        .split("\n")
        .map((t) => t.trim())
        .filter(Boolean),
  };
}

/** Real opener: `gh pr create` only. No merge, no ready, no push. */
export function realOpener(repo: string): PrOpener {
  return {
    open: async (req) =>
      (
        await runCmd(
          "gh",
          [
            "pr",
            "create",
            "--base",
            req.base,
            "--head",
            req.head,
            "--title",
            req.title,
            "--body",
            req.body,
          ],
          repo,
          GH_LIMIT_MS,
        )
      ).trim(),
  };
}

export async function runReleaseCommand(
  path: string,
  flags: ReleaseFlags,
): Promise<number> {
  const repo = resolve(path);
  return runRelease(flags, {
    git: realGit(repo),
    opener: realOpener(repo),
    now: () => new Date(),
    out: (l) => console.log(l),
    err: (l) => console.error(l),
  });
}
