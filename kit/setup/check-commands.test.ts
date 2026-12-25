import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { findCheckCommands } from "./check-commands.mjs";
import { run } from "./rachetari-json.mjs";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const repo = (pkg?: object, ...files: string[]): string => {
  const dir = mkdtempSync(join(tmpdir(), "check-commands-"));
  dirs.push(dir);
  if (pkg) writeFileSync(join(dir, "package.json"), JSON.stringify(pkg));
  for (const f of files) writeFileSync(join(dir, f), "");
  return dir;
};
const commandsIn = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "rachetari.json"), "utf8")).commands;

describe("findCheckCommands", () => {
  it("leaves out what the runner's defaults cover: pnpm scripts and vitest", () => {
    const pkg = {
      scripts: { lint: "eslint .", typecheck: "tsc", test: "vitest" },
      devDependencies: { vitest: "3" },
    };
    expect(findCheckCommands(repo(pkg, "pnpm-lock.yaml"))).toEqual({});
  });

  it("names an npm repo's own scripts, and skips a check it doesn't have", () => {
    const scripts = { "type-check": "tsc", test: "jest" };
    expect(findCheckCommands(repo({ scripts }))).toEqual({
      lint: [],
      typecheck: ["npm", "run", "type-check"],
      tests: ["npm", "run", "test"],
    });
  });

  it("takes the package manager from packageManager, then the lockfile", () => {
    const scripts = { lint: "eslint ." };
    const lint = (dir: string) => findCheckCommands(dir)?.lint?.[0];
    expect(lint(repo({ scripts, packageManager: "yarn@4.1.0" }, "pnpm-lock.yaml"))).toBe("yarn");
    expect(lint(repo({ scripts }, "bun.lock"))).toBe("bun");
  });

  it("uses tsc in a TypeScript repo with no script, and not npm init's test line", () => {
    const pkg = {
      scripts: { test: 'echo "Error: no test specified" && exit 1' },
      devDependencies: { typescript: "5" },
    };
    expect(findCheckCommands(repo(pkg, "tsconfig.json"))).toEqual({
      lint: [],
      typecheck: ["npx", "tsc", "--noEmit"],
      tests: [],
    });
  });

  it("knows nothing about another stack", () => {
    expect(findCheckCommands(repo())).toBeUndefined();
  });
});

describe("rachetari.json commands", () => {
  const npm = { scripts: { lint: "eslint .", test: "jest" } };

  it("are filled in when the file names none, and never over the owner's", () => {
    const dir = repo(npm);
    expect(run(dir).lines).toContain("check typecheck: none found, skipped");
    const found = { lint: ["npm", "run", "lint"], typecheck: [], tests: ["npm", "run", "test"] };
    expect(commandsIn(dir)).toEqual(found);
    expect(run(dir).lines[0]).toContain("unchanged");

    const mine = repo(npm);
    writeFileSync(join(mine, "rachetari.json"), '{"version":1,"commands":{"lint":[]}}');
    run(mine);
    expect(commandsIn(mine)).toEqual({ lint: [] });
  });

  it("say so when nothing was found, and take --command", () => {
    const dir = repo();
    expect(run(dir).lines).toContain("checks: none found; set each with --command");
    const commands = ["tests=uv run pytest", "lint=off"];
    expect(run(dir, { options: { commands } }).lines).toContain("check tests: uv run pytest");
    expect(commandsIn(dir)).toEqual({ tests: ["uv", "run", "pytest"], lint: [] });
    expect(run(dir, { options: { commands: ["build=make"] } }).status).toBe("error");
  });
});
