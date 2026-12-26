import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { checkTools, fastForward, installSteps, readFlags, spawnPlan } from "../install.mjs";

describe("the flags", () => {
  it("reads the known ones and refuses the rest", () => {
    expect(readFlags(["--update", "--shell"])).toEqual({ shell: true, update: true, help: false });
    expect(readFlags(["--udpate"])).toBeNull();
  });
});

describe("the tools it needs", () => {
  const having =
    (...tools: string[]) =>
    (...command: string[]) =>
      tools.includes(command.join(" "));

  it("stops without Node 22, git or pnpm", () => {
    const all = having("git", "pnpm", "claude", "gh");
    expect(checkTools("20.19.0", all).problem).toContain("Node 20.19.0 is too old");
    expect(checkTools("22.1.0", having("pnpm")).problem).toContain("git is missing");
    expect(checkTools("22.1.0", having("git")).problem).toContain("pnpm is missing");
    expect(checkTools("24.0.0", all)).toEqual({ problem: undefined, warnings: [], pnpm: ["pnpm"] });
  });

  it("uses corepack when pnpm itself isn't there", () => {
    expect(checkTools("22.1.0", having("git", "corepack pnpm")).pnpm).toEqual(["corepack", "pnpm"]);
  });

  it("only warns about claude and gh", () => {
    const { problem, warnings } = checkTools("22.1.0", having("git", "pnpm"));
    expect(problem).toBeUndefined();
    expect(warnings).toEqual([
      expect.stringContaining("claude is missing"),
      expect.stringContaining("gh is missing"),
    ]);
  });
});

describe("the steps", () => {
  const commands = (shell: boolean): string[] =>
    installSteps(["pnpm"], shell).map((s: { command: string[] }) => s.command.join(" "));

  it("leaves the desktop app out unless asked", () => {
    expect(commands(false)[0]).toContain("--filter @arynbht/rachetari...");
    expect(commands(false).join("\n")).not.toMatch(/desktop|electron/);
    expect(commands(true)[0]).not.toContain("--filter");
    expect(commands(true).join("\n")).toContain("install-electron");
  });

  it("starts the .cmd tools through a shell on Windows, and only there", () => {
    expect(spawnPlan("pnpm", ["build"], "win32")).toEqual({ file: "pnpm build", args: [], shell: true });
    expect(spawnPlan("pnpm", ["build"], "linux")).toEqual({ file: "pnpm", args: ["build"], shell: false });
    expect(spawnPlan("git", ["status"], "win32").shell).toBe(false);
  });

  it("gives the Windows shell only words it can't misread", () => {
    for (const shell of [true, false])
      for (const { command } of installSteps(["corepack", "pnpm"], shell)) {
        const plan = spawnPlan(command[0], command.slice(1), "win32");
        if (plan.shell) expect(plan.file).toMatch(/^[\w@./= -]+$/);
      }
  });
});

describe("--update", () => {
  let tmp: string;
  let origin: string;
  let checkout: string;
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const commit = (repo: string, file: string, text: string): void => {
    writeFileSync(join(repo, file), text);
    git(repo, "add", file);
    git(repo, "commit", "-qm", file);
  };

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "machine-install-"));
    origin = join(tmp, "origin");
    checkout = join(tmp, "checkout");
    git(tmp, "init", "-q", "-b", "develop", origin);
    commit(origin, "a.txt", "one\n");
    git(tmp, "clone", "-q", origin, checkout);
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  it("moves to the new version, and says so when there is none", () => {
    expect(fastForward(checkout).moved).toContain("develop is already up to date");
    commit(origin, "a.txt", "two\n");
    expect(fastForward(checkout).moved).toContain("develop moved from");
    expect(git(checkout, "rev-parse", "HEAD")).toBe(git(origin, "rev-parse", "HEAD"));
  });

  it("refuses a checkout with local changes and keeps them", () => {
    commit(origin, "a.txt", "two\n");
    writeFileSync(join(checkout, "a.txt"), "mine\n");
    expect(fastForward(checkout).refused).toMatch(/local changes[\s\S]*a\.txt/);
    expect(readFileSync(join(checkout, "a.txt"), "utf8")).toBe("mine\n");
  });

  it("refuses when an untracked file is in the way and keeps it", () => {
    commit(origin, "b.txt", "theirs\n");
    writeFileSync(join(checkout, "b.txt"), "mine\n");
    expect(fastForward(checkout).refused).toMatch(/b\.txt[\s\S]*Nothing was changed/);
    expect(readFileSync(join(checkout, "b.txt"), "utf8")).toBe("mine\n");
  });

  it("refuses a branch that has gone its own way and keeps its commits", () => {
    commit(origin, "a.txt", "two\n");
    commit(checkout, "c.txt", "mine\n");
    const mine = git(checkout, "rev-parse", "HEAD");
    expect(fastForward(checkout).refused).toContain("can't fast-forward to origin/develop");
    expect(git(checkout, "rev-parse", "HEAD")).toBe(mine);
    expect(existsSync(join(checkout, "c.txt"))).toBe(true);
  });

  it("refuses a branch with no upstream", () => {
    git(checkout, "switch", "-qc", "try");
    expect(fastForward(checkout).refused).toContain("The branch try isn't on GitHub");
  });
});
