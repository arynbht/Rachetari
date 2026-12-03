import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import {
  BUDGET_LEVELS,
  FORMAT_VERSION,
  GENERATIONS,
  KIT_VERSION,
  currentDefaults,
} from "./rachetari-defaults.mjs";
import { checkConfig, mergeConfig, run } from "./rachetari-json.mjs";

const script = fileURLToPath(new URL("./rachetari-json.mjs", import.meta.url));
const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const repo = (config?: unknown): string => {
  const dir = mkdtempSync(join(tmpdir(), "rachetari-json-"));
  dirs.push(dir);
  if (config !== undefined)
    writeFileSync(
      join(dir, "rachetari.json"),
      typeof config === "string" ? config : JSON.stringify(config, null, 2),
    );
  return dir;
};
const fileOf = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "rachetari.json"), "utf8"));

/** Every path a re-run compares as one value, as section 3's doc must name it. */
const unitPaths = (obj: Record<string, unknown>, prefix = ""): string[] =>
  Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    const object =
      typeof value === "object" && value !== null && !Array.isArray(value);
    return object && !/^models\.roles\./.test(path)
      ? unitPaths(value as Record<string, unknown>, path)
      : [path];
  });

describe("a missing rachetari.json", () => {
  it("gets the current defaults, markers first, roles from the default budget", () => {
    const dir = repo();
    const result = run(dir);
    expect(result.status).toBe("ok");
    const config = fileOf(dir);
    expect(Object.keys(config).slice(0, 2)).toEqual(["version", "kit"]);
    expect(config.version).toBe(FORMAT_VERSION);
    expect(config.kit).toBe(KIT_VERSION);
    expect(config).toEqual({
      version: FORMAT_VERSION,
      kit: KIT_VERSION,
      ...currentDefaults(),
    });
    expect(config.models.roles).toEqual(GENERATIONS.at(-1)?.roles.medium);
  });

  it("is left byte for byte on a second run", () => {
    const dir = repo();
    run(dir);
    const first = readFileSync(join(dir, "rachetari.json"), "utf8");
    expect(run(dir).lines[0]).toMatch(/unchanged/);
    expect(readFileSync(join(dir, "rachetari.json"), "utf8")).toBe(first);
  });
});

describe("a re-run", () => {
  it("keeps values the owner changed and keys the kit doesn't know", () => {
    const mine = mergeConfig(undefined).config;
    mine.reviewBudget.linesPerRun = 800;
    mine.riskPaths.auth = ["src/login/**"];
    mine.models.roles.builder = { model: "opus", effort: "medium" };
    mine.worktrees = { root: "../x.wt" };
    mine.ownerNote = "mine";
    delete mine.ci;
    const { config, report } = mergeConfig(mine);
    expect(config.reviewBudget.linesPerRun).toBe(800);
    expect(config.riskPaths.auth).toEqual(["src/login/**"]);
    expect(config.models.roles.builder).toEqual({ model: "opus", effort: "medium" });
    expect(config.worktrees).toEqual({ root: "../x.wt" });
    expect(config.ownerNote).toBe("mine");
    expect(config.ci).toEqual(currentDefaults().ci);
    expect(report.added).toEqual(["ci"]);
    expect(report.kept.sort()).toEqual(
      ["models.roles.builder", "reviewBudget.linesPerRun", "riskPaths.auth"].sort(),
    );
  });

  it("replaces a default an earlier kit wrote, and only that", () => {
    const old = mergeConfig(undefined).config;
    const changed = structuredClone(old);
    changed.reviewBudget.cardsPerRun = 9;
    const next = structuredClone(GENERATIONS.at(-1)!);
    next.kit = "9.9.9";
    next.values.reviewBudget = { linesPerRun: 2000, cardsPerRun: 7, minutesPerDay: 45 };
    next.roles.medium.builder = { model: "sonnet", effort: "high" };
    GENERATIONS.push(next);
    try {
      const fromOld = mergeConfig(old);
      expect(fromOld.config.reviewBudget).toEqual(next.values.reviewBudget);
      expect(fromOld.config.models.roles.builder).toEqual({ model: "sonnet", effort: "high" });
      expect(fromOld.report.updated.sort()).toEqual(
        ["models.roles.builder", "reviewBudget.cardsPerRun", "reviewBudget.linesPerRun"].sort(),
      );
      const fromChanged = mergeConfig(changed);
      expect(fromChanged.config.reviewBudget.cardsPerRun).toBe(9);
      expect(fromChanged.config.reviewBudget.linesPerRun).toBe(2000);
    } finally {
      GENERATIONS.pop();
    }
  });

  it("moves the default roles to a budget level the owner picked, keeping a role they set", () => {
    const config = mergeConfig(undefined).config;
    config.models.budget = "small";
    config.models.roles.reviewer = { model: "opus", effort: "max" };
    const merged = mergeConfig(config).config;
    expect(merged.models.budget).toBe("small");
    expect(merged.models.roles.planner).toEqual(GENERATIONS.at(-1)?.roles.small.planner);
    expect(merged.models.roles.builder).toEqual(GENERATIONS.at(-1)?.roles.small.builder);
    expect(merged.models.roles.reviewer).toEqual({ model: "opus", effort: "max" });
  });

  it("writes nothing over a file it can't read or a newer format", () => {
    for (const content of ["{ not json", "[1, 2]", JSON.stringify({ version: FORMAT_VERSION + 1 })]) {
      const dir = repo(content);
      expect(run(dir).status).toBe("error");
      expect(readFileSync(join(dir, "rachetari.json"), "utf8")).toBe(content);
    }
  });
});

describe("the check", () => {
  it("passes every generation's defaults at every budget level", () => {
    for (const level of BUDGET_LEVELS)
      expect(checkConfig({ version: 1, kit: KIT_VERSION, ...currentDefaults(level) })).toEqual([]);
    for (const gen of GENERATIONS)
      expect(Object.keys(gen.roles).sort()).toEqual([...BUDGET_LEVELS].sort());
    expect(GENERATIONS.at(-1)?.kit).toBe(KIT_VERSION);
  });

  it("names each value the runner couldn't use, and the CLI exits 1 for them", () => {
    const config = mergeConfig(undefined).config;
    config.reviewBudget.linesPerRun = 0;
    config.models.budget = "huge";
    config.models.roles.builder.effort = "lots";
    config.branches.staging = "yes";
    expect(checkConfig(config).map((p) => p.split(":")[0])).toEqual([
      "reviewBudget.linesPerRun",
      "models.budget",
      "models.roles.builder.effort",
      "branches.staging",
    ]);
    const dir = repo(config);
    const cli = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
    expect(cli.status).toBe(1);
    expect(cli.stdout).toMatch(/problems: reviewBudget\.linesPerRun/);
    expect(cli.stdout).toMatch(/kept yours: .*models\.budget/);
  });
});

describe("the CLI", () => {
  it("writes nothing with --dry-run and says what it would do", () => {
    const dir = repo();
    const cli = spawnSync(process.execPath, [script, dir, "--dry-run"], {
      encoding: "utf8",
    });
    expect(cli.status).toBe(0);
    expect(cli.stdout).toMatch(/would be written/);
    expect(existsSync(join(dir, "rachetari.json"))).toBe(false);
  });
});

describe("the docs", () => {
  it("name every key /setup writes, and /setup runs the script", () => {
    const doc = read("./rachetari-json.md");
    for (const path of ["version", "kit", ...unitPaths(currentDefaults())])
      expect(doc, path).toContain(`\`${path}\``);
    expect(read("./SKILL.md")).toContain("${CLAUDE_SKILL_DIR}/rachetari-json.mjs");
  });
});
