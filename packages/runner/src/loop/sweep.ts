import type { GitRunner } from "../preflight/types.js";
import type { ProcessRunner } from "../pipeline/types.js";
import { unlinkDependencies, type LinkFs } from "../pipeline/link-deps.js";
import { isProtectedBranch } from "./cleanup.js";

/** A pull request as the sweep needs it: what it is from, into, and where it stands. */
export interface PullRef {
  number: number;
  state: "OPEN" | "MERGED" | "CLOSED";
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
}

export interface SweepItem {
  kind: "worktree" | "local" | "remote";
  /** The branch, or the worktree's folder. */
  name: string;
  sha: string;
  sweep: boolean;
  why: string;
}

export interface SweepInput {
  repoPath: string;
  /** rachetari.json `integration`. */
  integration: string;
  prs: readonly PullRef[];
  remote?: string;
  /** Judge only these branches (a run's own sweep looks at `card/*` alone). */
  only?: (branch: string) => boolean;
}

interface Worktree {
  path: string;
  head: string;
  branch?: string;
  locked: boolean;
}

const lines = (text: string): string[] => text.split(/\r?\n/).filter(Boolean);
const PUSH_BATCH = 25;

/** Every pull request of the repo, through `gh`; undefined when it can't say. */
export async function listPullRefs(
  proc: ProcessRunner,
  repoPath: string,
): Promise<PullRef[] | undefined> {
  const fields = "number,state,headRefName,headRefOid,baseRefName";
  try {
    const r = await proc.run({
      bin: "gh",
      args: ["pr", "list", "--state=all", "--limit=1000", `--json=${fields}`],
      cwd: repoPath,
      timeoutMs: 60_000,
    });
    return r.code === 0 ? (JSON.parse(r.stdout) as PullRef[]) : undefined;
  } catch {
    return undefined;
  }
}

async function readWorktrees(
  git: GitRunner,
  repoPath: string,
): Promise<Worktree[]> {
  const r = await git.run(["worktree", "list", "--porcelain"], repoPath);
  return r.stdout
    .split(/\r?\n\r?\n/)
    .filter((b) => b.trim())
    .map((block) => {
      const at = (key: string) =>
        lines(block)
          .find((l) => l === key || l.startsWith(`${key} `))
          ?.slice(key.length + 1);
      const branch = at("branch")?.replace(/^refs\/heads\//, "");
      return {
        path: at("worktree") ?? "",
        head: at("HEAD") ?? "",
        ...(branch ? { branch } : {}),
        locked: at("locked") !== undefined,
      };
    });
}

async function readRefs(
  git: GitRunner,
  repoPath: string,
  prefix: string,
): Promise<Array<{ name: string; sha: string; day: string }>> {
  const r = await git.run(
    [
      "for-each-ref",
      "--format=%(objectname) %(committerdate:short) %(refname)",
      prefix,
    ],
    repoPath,
  );
  return lines(r.stdout).flatMap((l) => {
    const [sha = "", day = "", ref = ""] = l.split(" ");
    const name = ref.slice(prefix.length);
    return name === "HEAD" ? [] : [{ name, sha, day }];
  });
}

/**
 * Says why a branch is merged, or undefined. A merged pull request with exactly this head
 * counts, and so does a tip that a merge commit brought into a base. A tip on the base's
 * own line does not: a branch just cut, with nothing on it yet, looks the same.
 */
async function mergeJudge(
  git: GitRunner,
  input: SweepInput,
): Promise<(branch: string, sha: string) => string | undefined> {
  const remote = input.remote ?? "origin";
  const reach = new Map<string, { all: Set<string>; own: Set<string> }>();
  for (const base of new Set([input.integration, "staging", "main"])) {
    const ref = `refs/remotes/${remote}/${base}`;
    const all = await git.run(["rev-list", ref], input.repoPath);
    if (all.code !== 0) continue;
    const own = await git.run(
      ["rev-list", "--first-parent", ref],
      input.repoPath,
    );
    reach.set(base, {
      all: new Set(lines(all.stdout)),
      own: new Set(lines(own.stdout)),
    });
  }
  const merged = new Map(
    input.prs
      .filter((p) => p.state === "MERGED")
      .map((p) => [`${p.headRefName}@${p.headRefOid}`, p.number]),
  );
  return (branch, sha) => {
    const pr = merged.get(`${branch}@${sha}`);
    if (pr !== undefined) return `PR #${pr} merged`;
    for (const [base, { all, own }] of reach)
      if (all.has(sha) && !own.has(sha)) return `merged into ${base}`;
    return undefined;
  };
}

/** Why a worktree whose branch is merged must stay, or undefined. */
async function worktreeHolds(
  git: GitRunner,
  path: string,
): Promise<string | undefined> {
  const st = await git.run(["status", "--porcelain"], path);
  if (st.code !== 0) return "its state can't be read";
  if (st.stdout.trim() !== "") return "uncommitted changes";
  // Ignored files go with the folder, and a .env may be the only copy of a secret.
  const ignored = await git.run(
    [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "--",
      ":(glob)**/.env*",
    ],
    path,
  );
  const env = lines(ignored.stdout)[0];
  return env ? `holds ${env}, which git ignores` : undefined;
}

/**
 * What a merge left behind: branches on the remote and here, and worktrees. Only merged
 * work is swept. Never swept: a protected branch, either end of an open pull request, the
 * main checkout, a locked or detached worktree, and one holding work or a .env file.
 * Changes nothing.
 */
export async function planSweep(
  git: GitRunner,
  input: SweepInput,
): Promise<SweepItem[]> {
  const { repoPath, prs } = input;
  const remote = input.remote ?? "origin";
  const mergedAs = await mergeJudge(git, input);
  const wanted = input.only ?? (() => true);
  const judge = (branch: string, sha: string, day?: string) => {
    if (isProtectedBranch(branch) || branch === input.integration)
      return { sweep: false, why: "protected" };
    const open = prs.find(
      (p) =>
        p.state === "OPEN" &&
        (p.headRefName === branch || p.baseRefName === branch),
    );
    if (open) return { sweep: false, why: `open PR #${open.number}` };
    const why = mergedAs(branch, sha);
    if (why) return { sweep: true, why };
    const closed = prs.find(
      (p) => p.state === "CLOSED" && p.headRefName === branch,
    );
    return {
      sweep: false,
      why: `not merged${closed ? `, PR #${closed.number} was closed` : ""}${day ? `, last commit ${day}` : ""}`,
    };
  };

  const items: SweepItem[] = [];
  const staying = new Map<string, string>();
  const [main, ...others] = await readWorktrees(git, repoPath);
  if (main?.branch) staying.set(main.branch, main.path);
  for (const wt of others) {
    if (!wanted(wt.branch ?? "")) continue;
    let v = wt.branch
      ? judge(wt.branch, wt.head)
      : { sweep: false, why: "on no branch, may be in use" };
    const holds = v.sweep
      ? wt.locked
        ? "locked"
        : await worktreeHolds(git, wt.path)
      : undefined;
    if (holds) v = { sweep: false, why: `${v.why}, but ${holds}` };
    if (!v.sweep && wt.branch) staying.set(wt.branch, wt.path);
    items.push({ kind: "worktree", name: wt.path, sha: wt.head, ...v });
  }
  const add = async (kind: "local" | "remote", prefix: string) => {
    for (const { name, sha, day } of await readRefs(git, repoPath, prefix)) {
      if (!wanted(name)) continue;
      const v = judge(name, sha, day);
      const at = kind === "local" ? staying.get(name) : undefined;
      items.push({
        kind,
        name,
        sha,
        ...(v.sweep && at
          ? { sweep: false, why: `${v.why}, but checked out in ${at}` }
          : v),
      });
    }
  };
  await add("local", "refs/heads/");
  await add("remote", `refs/remotes/${remote}/`);
  return items;
}

/** Removes what `planSweep` marked, worktrees first; returns what failed, in words. */
export async function applySweep(
  git: GitRunner,
  items: readonly SweepItem[],
  at: { repoPath: string; remote?: string; fs?: Partial<LinkFs> },
): Promise<string[]> {
  const remote = at.remote ?? "origin";
  const failed: string[] = [];
  const step = async (what: string, args: string[]): Promise<void> => {
    const r = await git.run(args, at.repoPath);
    if (r.code !== 0) failed.push(`${what}: ${lines(r.stderr)[0] ?? "failed"}`);
  };
  const of = (kind: SweepItem["kind"]) =>
    items.filter((i) => i.sweep && i.kind === kind);
  for (const w of of("worktree")) {
    // The link first, so nothing can follow it into the main checkout's packages.
    await unlinkDependencies(at.fs, w.name);
    await step(`worktree ${w.name}`, ["worktree", "remove", w.name]);
  }
  await git.run(["worktree", "prune"], at.repoPath);
  // Deleted only while still at the commit that was judged, here and on the remote.
  for (const b of of("local"))
    await step(`branch ${b.name}`, [
      "update-ref",
      "-d",
      `refs/heads/${b.name}`,
      b.sha,
    ]);
  const gone = of("remote");
  for (let i = 0; i < gone.length; i += PUSH_BATCH) {
    const batch = gone.slice(i, i + PUSH_BATCH);
    await step(`${remote} ${batch.map((b) => b.name).join(", ")}`, [
      "push",
      ...batch.map((b) => `--force-with-lease=refs/heads/${b.name}:${b.sha}`),
      remote,
      ...batch.map((b) => `:refs/heads/${b.name}`),
    ]);
  }
  return failed;
}
