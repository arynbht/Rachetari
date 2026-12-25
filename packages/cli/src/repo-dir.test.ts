import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { repoDir } from "./repo-dir.js";

const root = mkdtempSync(join(tmpdir(), "rachetari-dir-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("repoDir", () => {
  it("names a project opened through a link the way git does", () => {
    const real = join(root, "real");
    const link = join(root, "link");
    mkdirSync(real);
    execFileSync("git", ["init", "-q", real]);
    symlinkSync(real, link, "junction");
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd: link,
      encoding: "utf8",
    }).trim();
    expect(repoDir(link).replaceAll("\\", "/")).toBe(top);
  });

  it("leaves a folder that isn't there to the command's own message", () => {
    expect(repoDir("no/such")).toBe(resolve("no/such"));
  });
});
