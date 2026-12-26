import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createGitRunner } from "../../preflight/git.js";
import { fakeGit } from "../fakes.js";
import { checkRedesign } from "./check.js";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  });

const PAGE = `${"/* a long file */\n".repeat(200)}
:root { --radius: 8px; --ink: #222; }
.hero { display: flex; padding: 16px; border-radius: var(--radius); color: var(--ink); }`;

/** A repo with one page on develop and one changed on a card's branch. */
async function changed(after: string): Promise<string> {
  const cwd = await mkdtemp(join(tmpdir(), "rachetari-recolor-"));
  dirs.push(cwd);
  git(cwd, "init", "-q", "-b", "develop");
  // An owner's own git settings must not change what the check reads.
  git(cwd, "config", "diff.noprefix", "true");
  git(cwd, "config", "color.ui", "always");
  const save = async (text: string, message: string) => {
    await writeFile(join(cwd, "page.css"), text);
    git(cwd, "add", "-A");
    git(cwd, "commit", "-qm", message);
  };
  await save(PAGE, "old");
  git(cwd, "checkout", "-q", "-b", "card/T-1");
  await save(after, "new");
  return cwd;
}

describe("checkRedesign, on real git", () => {
  it("reads whole files, not only the changed lines", async () => {
    const cwd = await changed(PAGE.replace("#222", "#333"));
    const v = await checkRedesign(createGitRunner(), cwd, "develop");
    expect(v).toMatchObject({ judged: true, ok: false });
    expect(v.why).toMatch(/^Only colours changed\./);
  });

  it("passes a page built anew", async () => {
    const cwd = await changed(
      `.top { display: grid; grid-template-columns: 1fr 3fr; min-height: 90vh; gap: 48px; padding: 96px 32px 0; margin: 0 auto; }
.top h1 { font-size: 120px; line-height: 0.9; font-weight: 300; border-top: 4px solid; border-radius: 0; }`,
    );
    const v = await checkRedesign(createGitRunner(), cwd, "develop");
    expect(v).toEqual({ judged: true, ok: true, why: "" });
  });

  it("judges nothing when git doesn't answer", async () => {
    const { git: broken } = fakeGit([
      [(a) => a[0] === "diff", { code: 128, stderr: "bad revision" }],
    ]);
    expect(await checkRedesign(broken, "/x", "develop")).toEqual({
      judged: false,
      why: "git diff failed: bad revision",
    });
  });
});
