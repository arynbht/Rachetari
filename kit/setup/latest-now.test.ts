import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { latestNow } from "./templates/skills/pickup/latest-now.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" });

function commit(cwd: string, file: string, text: string, msg: string, date: string, committed = date): void {
  writeFileSync(join(cwd, file), text);
  git(cwd, "add", file);
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", msg], {
    cwd,
    env: { ...process.env, GIT_COMMITTER_DATE: committed, GIT_AUTHOR_DATE: date },
  });
}

describe("latest-now (pickup)", () => {
  it("lists remote branches whose NOW.md changed, newest first, and skips the rest", () => {
    const root = mkdtempSync(join(tmpdir(), "now-"));
    dirs.push(root);
    const origin = join(root, "origin");
    git(root, "init", "-q", "-b", "main", origin);
    commit(origin, "a.txt", "a", "start", "2026-12-01T10:00:00Z");
    git(origin, "checkout", "-q", "-b", "refit/one");
    commit(origin, "NOW.md", "# Now\nold", "wip(handoff): one", "2026-12-10T10:00:00Z");
    git(origin, "checkout", "-q", "main");
    git(origin, "checkout", "-q", "-b", "refit/two");
    commit(origin, "NOW.md", "# Now\nnew", "wip(handoff): two", "2026-12-20T10:00:00Z");
    commit(origin, "b.txt", "b", "later, not NOW.md", "2026-12-21T10:00:00Z");
    git(origin, "checkout", "-q", "main");
    const clone = join(root, "clone");
    git(root, "clone", "-q", origin, clone);

    const rows = latestNow(clone);
    expect(rows.map((r) => r.ref)).toEqual(["origin/refit/two", "origin/refit/one"]);
    expect(rows[0]?.subject).toBe("wip(handoff): two");
    expect(rows[0]?.date.startsWith("2026-12-20")).toBe(true);
  });

  it("dates by author time, so a rebased old branch doesn't sort first", () => {
    const root = mkdtempSync(join(tmpdir(), "now-"));
    dirs.push(root);
    const origin = join(root, "origin");
    git(root, "init", "-q", "-b", "main", origin);
    commit(origin, "a.txt", "a", "start", "2026-12-01T10:00:00Z");
    git(origin, "checkout", "-q", "-b", "refit/rebased");
    commit(origin, "NOW.md", "# Now\nold", "old, rebased today", "2026-12-05T10:00:00Z", "2026-12-21T09:00:00Z");
    git(origin, "checkout", "-q", "main");
    git(origin, "checkout", "-q", "-b", "refit/fresh");
    commit(origin, "NOW.md", "# Now\nnew", "fresh", "2026-12-20T10:00:00+05:00");
    git(origin, "checkout", "-q", "main");
    const clone = join(root, "clone");
    git(root, "clone", "-q", origin, clone);

    expect(latestNow(clone).map((r) => r.ref)).toEqual(["origin/refit/fresh", "origin/refit/rebased"]);
  });
});
