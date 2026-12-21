import { mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { containedReadPath, isInsideRepo } from "./paths.js";

describe("isInsideRepo", () => {
  const root = resolve("/repo");
  it("treats the root itself as inside", () => {
    expect(isInsideRepo(root, root)).toBe(true);
  });
  it("rejects a parent", () => {
    expect(isInsideRepo(root, resolve("/"))).toBe(false);
  });
  it("keeps a sibling-looking name that is actually contained", () => {
    expect(isInsideRepo(root, join(root, "..foo/bar"))).toBe(true);
  });
});

// Symlink creation needs privileges on Windows; skip gracefully where it fails.
async function canSymlink(dir: string): Promise<boolean> {
  try {
    await symlink(join(dir, "nope"), join(dir, ".__symtest"));
    await rm(join(dir, ".__symtest"), { force: true });
    return true;
  } catch {
    return false;
  }
}

describe("containedReadPath", () => {
  const made: string[] = [];
  afterEach(async () => {
    for (const d of made) await rm(d, { recursive: true, force: true });
    made.length = 0;
  });

  it("containedReadPath returns null for a symlink escaping the repo", async () => {
    const root = await mkdtemp(join(tmpdir(), "rachetari-sym-"));
    made.push(root);
    const outside = await mkdtemp(join(tmpdir(), "rachetari-out-"));
    made.push(outside);
    if (!(await canSymlink(root))) return;

    await writeFile(join(outside, "creds"), "secret", "utf8");
    await symlink(join(outside, "creds"), join(root, "app.yml"));
    expect(await containedReadPath(root, "app.yml")).toBeNull();
  });

  it("containedReadPath resolves a normal in-repo file", async () => {
    const root = await mkdtemp(join(tmpdir(), "rachetari-sym-"));
    made.push(root);
    await writeFile(join(root, "real.txt"), "hi", "utf8");
    expect(await containedReadPath(root, "real.txt")).toBe(
      await realpath(join(root, "real.txt")),
    );
  });
});
