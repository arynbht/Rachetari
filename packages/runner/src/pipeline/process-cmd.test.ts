import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { fakeGit, fakePipelineDeps, fakeProc } from "./fakes.js";
import { runChecks, skippedChecks } from "./checks.js";
import {
  assertSafeCmdArg,
  cmdExePlan,
  createProcessRunner,
  isCmdScript,
  planSpawn,
} from "./process.js";

const NODE = "/n/node.exe";

describe("planSpawn (pure)", () => {
  it("passes through on non-Windows and for real executables", () => {
    expect(planSpawn("pnpm", ["lint"], "linux", NODE, () => true)).toEqual({
      bin: "pnpm",
      args: ["lint"],
      verbatim: false,
    });
    expect(
      planSpawn("git.exe", ["status"], "win32", NODE, () => true).bin,
    ).toBe("git.exe");
  });
  it("runs a bare npm.cmd as npm off Windows, and leaves a path alone (trial F52)", () => {
    const bin = (b: string) =>
      planSpawn(b, ["test"], "linux", NODE, () => true).bin;
    expect(bin("npm.cmd")).toBe("npm");
    expect(bin("pnpm.cmd")).toBe("pnpm");
    expect(bin("./tools/npm.cmd")).toBe("./tools/npm.cmd");
  });

  it("finds a plain npm, npx, pnpm or yarn on Windows, where they are .cmd files", () => {
    const plan = (bin: string, exists: boolean) =>
      planSpawn(bin, ["test"], "win32", NODE, () => exists);
    expect(plan("npm", true)).toEqual(plan("npm.cmd", true));
    for (const tool of ["npm", "npx", "pnpm", "yarn"]) {
      expect(plan(tool, false).bin, tool).toBe("cmd.exe");
      expect(plan(tool, false).args.at(-1), tool).toContain(`${tool}.cmd`);
    }
    expect(plan("git", false).bin).toBe("git");
  });

  it("runs npm.cmd as node + npm-cli.js when that file exists", () => {
    const p = planSpawn("npm.cmd", ["run", "x"], "win32", NODE, () => true);
    expect(p.bin).toBe(NODE);
    expect(p.args[0]).toMatch(/node_modules.npm.bin.npm-cli[.]js$/);
    expect(p.args.slice(1)).toEqual(["run", "x"]);
  });
  it("uses cmd.exe for pnpm.cmd, and for npm.cmd without the JS entry", () => {
    for (const [bin, exists] of [
      ["pnpm.cmd", true],
      ["npm.cmd", false],
    ] as const) {
      const p = planSpawn(bin, ["vitest", "run"], "win32", NODE, () => exists);
      expect(p).toEqual({
        bin: "cmd.exe",
        args: ["/d", "/s", "/c", `""${bin}" vitest run"`],
        verbatim: true,
      });
    }
  });
  it("quotes arguments with spaces and empty arguments", () => {
    expect(cmdExePlan("a b/x.cmd", ["p q", ""]).args[3]).toBe(
      `""a b/x.cmd" "p q" """`,
    );
  });
  it("recognises .cmd and .bat only", () => {
    expect(isCmdScript("X.CMD")).toBe(true);
    expect(isCmdScript("a.bat")).toBe(true);
    expect(isCmdScript("claude.exe")).toBe(false);
  });
});

describe("assertSafeCmdArg", () => {
  it.each(["&", "|", "<", ">", "^", '"', "%", "!", "`", "a\nb"])(
    "rejects %j and names the argument",
    (c) => {
      expect(() => assertSafeCmdArg(`x${c}y`)).toThrow(/argument .*x.*y/);
    },
  );
  it("accepts ordinary arguments and refuses via the runner without spawning", async () => {
    expect(() => assertSafeCmdArg("--changed")).not.toThrow();
    expect(() => cmdExePlan("pnpm.cmd", ["a&b"])).toThrow(/a&b/);
  });
});

describe("empty check command means skipped", () => {
  const base = {
    cwd: "/wt",
    base: "develop",
    filesInScope: [],
    riskPaths: {} as never,
    platform: "linux",
    timeoutMs: 1000,
  };
  it("skips `lint: []` visibly and runs the others", async () => {
    const { proc, specs } = fakeProc(() => ({}));
    const d = fakePipelineDeps(fakeGit().git, proc);
    const rep = await runChecks(d, { ...base, commands: { lint: [] } });
    expect(rep.ok).toBe(true);
    expect(rep.runs[0]).toEqual({
      id: "lint",
      ok: true,
      tail: "skipped (not configured)",
      skipped: true,
    });
    expect(skippedChecks(rep)).toEqual(["lint"]);
    expect(specs.map((s) => s.args[0])).toEqual(["typecheck", "vitest"]);
  });
  it("an absent lint keeps the default command", async () => {
    const { proc, specs } = fakeProc(() => ({}));
    const d = fakePipelineDeps(fakeGit().git, proc);
    await runChecks(d, { ...base, commands: {} });
    expect(specs[0]?.args).toEqual(["lint"]);
  });
});

describe.skipIf(process.platform !== "win32")("real .cmd on Windows", () => {
  it("runs npm.cmd --version through the runner", async () => {
    const r = await createProcessRunner().run({
      bin: "npm.cmd",
      args: ["--version"],
      cwd: process.cwd(),
      env: { ...(process.env as Record<string, string>) },
      timeoutMs: 30_000,
    });
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);
  });
  it("runs a .cmd with a space in its path through cmd.exe, and refuses a bad argument", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rach cmd "));
    const script = join(dir, "echo it.cmd");
    writeFileSync(script, "@echo off\r\necho got %1\r\n");
    const spec = {
      bin: script,
      cwd: dir,
      env: { ...(process.env as Record<string, string>) },
      timeoutMs: 30_000,
    };
    const ok = await createProcessRunner().run({ ...spec, args: ["a b"] });
    expect(ok.code).toBe(0);
    expect(ok.stdout).toContain("got");
    const bad = await createProcessRunner().run({ ...spec, args: ["a&b"] });
    expect(bad.code).toBe(1);
    expect(bad.stderr).toMatch(/a&b/);
    rmSync(dir, { recursive: true, force: true });
  });
});
