import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { run as runCi } from "./ci-template.mjs";
import { detectEol, withEol } from "./eol.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
// A git repo whose own autocrlf is "false", so the machine's global setting can't leak in.
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "eol-"));
  dirs.push(dir);
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["config", "core.autocrlf", "false"], { cwd: dir });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

describe("detectEol", () => {
  it("takes .gitattributes first, then autocrlf, then existing files, then LF", () => {
    expect(detectEol(repo({ ".gitattributes": "* text=auto eol=crlf\n", "package.json": "{\n}\n" }))).toBe("crlf");
    expect(detectEol(repo({ ".gitattributes": "* text=auto eol=lf\n", "package.json": "{\r\n}\r\n" }))).toBe("lf");
    expect(detectEol(repo({ "package.json": "{\r\n}\r\n" }))).toBe("crlf");
    expect(detectEol(repo({ "package.json": "{\n}\n" }))).toBe("lf");
    expect(detectEol(repo({}))).toBe("lf");
    const dir = repo({ "package.json": "{\n}\n" });
    execFileSync("git", ["config", "core.autocrlf", "true"], { cwd: dir });
    expect(detectEol(dir)).toBe("crlf");
  });

  it("withEol sets every line ending", () => {
    expect(withEol("a\nb\r\nc", "crlf")).toBe("a\r\nb\r\nc");
    expect(withEol("a\r\nb\n", "lf")).toBe("a\nb\n");
  });

  it("the CI template is written with the repo's convention", () => {
    const dir = repo({ ".gitattributes": "* text=auto eol=crlf\n", "package.json": '{"scripts":{"test":"x"}}' });
    runCi(dir);
    const text = readFileSync(join(dir, ".github/workflows/ci.yml"), "utf8");
    expect(text).toContain("\r\n");
    expect(text.replace(/\r\n/g, "")).not.toContain("\n");
  });
});
