import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  ASSUMED_AGENT,
  FORMAT_VERSION,
  buildMachine,
  computeSlots,
  cpuPercent,
  cpuTimes,
  machinePath,
  readMachine,
  run,
  vitestWorkers,
} from "./baseline.mjs";

const script = fileURLToPath(new URL("./baseline.mjs", import.meta.url));
const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url), "utf8");

let home: string;
const saved = process.env.RACHETARI_HOME;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rachetari-home-"));
  process.env.RACHETARI_HOME = home;
});
afterEach(() => {
  if (saved === undefined) delete process.env.RACHETARI_HOME;
  else process.env.RACHETARI_HOME = saved;
  rmSync(home, { recursive: true, force: true });
});

const core = (busy: number, idle: number) => ({
  model: "x",
  speed: 1,
  times: { user: busy, nice: 0, sys: 0, idle, irq: 0 },
});

describe("CPU from two os.cpus() samples", () => {
  it("is the busy share of the time between them, over every core", () => {
    const before = cpuTimes([core(100, 900), core(100, 900)]);
    const after = cpuTimes([core(200, 1000), core(100, 1100)]);
    // 100 busy out of 400 elapsed across both cores.
    expect(cpuPercent(before, after)).toBe(25);
  });

  it("is 0 when no time passed, and never above 100", () => {
    const t = cpuTimes([core(5, 5)]);
    expect(cpuPercent(t, t)).toBe(0);
    expect(cpuPercent({ busy: 0, total: 0 }, { busy: 50, total: 10 })).toBe(100);
  });
});

describe("slots", () => {
  it("is how many agents fit under 80% of both CPU and RAM", () => {
    // CPU room 70 / 10 = 7; RAM room 25.6 - 8 = 17.6 GB / 3 = 5.
    expect(
      computeSlots({ totalGb: 32, idleCpu: 10, idleFreeGb: 24, agentCpu: 10, agentGb: 3 }),
    ).toEqual({ slots: 5, fits: true });
    // CPU is the limit here: 60 / 25 = 2.
    expect(
      computeSlots({ totalGb: 64, idleCpu: 20, idleFreeGb: 60, agentCpu: 25, agentGb: 1 }),
    ).toEqual({ slots: 2, fits: true });
  });

  it("is still 1 when even one agent goes over, with fits false", () => {
    expect(
      computeSlots({ totalGb: 16, idleCpu: 10, idleFreeGb: 3, agentCpu: 10, agentGb: 3 }),
    ).toEqual({ slots: 1, fits: false });
  });
});

describe("Vitest maxWorkers", () => {
  it("shares the cores free under 80% between the slots, at least 1", () => {
    // 16 cores x 70% = 11.2 cores, over 2 slots = 5.
    expect(vitestWorkers({ cores: 16, idleCpu: 10, slots: 2 })).toBe(5);
    expect(vitestWorkers({ cores: 4, idleCpu: 90, slots: 1 })).toBe(1);
  });
});

describe("machine.json", () => {
  const measured = { cores: 8, totalGb: 32, idleCpu: 10, idleFreeGb: 24 };

  it("assumes two cores and 3 GB per agent when no workload was measured", () => {
    const m = buildMachine({ ...measured, agent: null, now: new Date(0) });
    expect(m).toMatchObject({
      version: FORMAT_VERSION,
      measured: "1970-01-01T00:00:00.000Z",
      cores: 8,
      ramGb: 32,
      idle: { cpuPercent: 10, freeRamGb: 24 },
      agent: { cpuPercent: 25, ramGb: ASSUMED_AGENT.ramGb, workload: null },
      limitPercent: 80,
      slots: 2,
      fits: true,
      vitest: { maxWorkers: 2 },
    });
  });

  it("uses a measured agent and names its workload", () => {
    const m = buildMachine({
      ...measured,
      agent: { cpuPercent: 10, ramGb: 2 },
      workload: "pnpm test",
    });
    expect(m.agent).toEqual({ cpuPercent: 10, ramGb: 2, workload: "pnpm test" });
    expect(m.slots).toBe(7);
  });

  it("lives in RACHETARI_HOME, else ~/.rachetari", () => {
    expect(machinePath()).toBe(join(home, "machine.json"));
  });

  it("reads as undefined when missing and null when it isn't JSON", () => {
    expect(readMachine()).toBeUndefined();
    writeFileSync(machinePath(), "{ nope");
    expect(readMachine()).toBeNull();
  });
});

describe("run", () => {
  it("measures and writes machine.json, then --if-missing leaves it", async () => {
    const first = await run({ idleMs: 50 });
    expect(first.status).toBe(0);
    const written = readMachine();
    expect(written).toEqual(first.machine);
    expect(first.lines[0]).toContain("machine.json written");

    const again = await run({ ifMissing: true, idleMs: 50 });
    expect(again.status).toBe(0);
    expect(again.lines[0]).toContain("left as it is");
    expect(readMachine()).toEqual(written);
  });

  it("--dry-run writes nothing", async () => {
    const result = await run({ idleMs: 50, dryRun: true });
    expect(result.lines[0]).toContain("would be written");
    expect(readMachine()).toBeUndefined();
  });

  it("leaves a newer format alone", async () => {
    writeFileSync(machinePath(), JSON.stringify({ version: FORMAT_VERSION + 1 }));
    const result = await run({ idleMs: 50 });
    expect(result.status).toBe(2);
    expect(readMachine()).toEqual({ version: FORMAT_VERSION + 1 });
  });

  it("measures a workload under the heavy lock, and writes nothing when it fails", async () => {
    const node = JSON.stringify(process.execPath);
    const ok = await run({
      idleMs: 50,
      workload: `${node} -e "const end = Date.now() + 300; while (Date.now() < end);"`,
    });
    expect(ok.status).toBe(0);
    expect(ok.machine?.agent.workload).toContain("-e");
    expect(ok.machine?.agent.cpuPercent).toBeGreaterThanOrEqual(5);

    rmSync(machinePath());
    const failed = await run({ idleMs: 50, workload: `${node} -e "process.exit(4)"` });
    expect(failed).toMatchObject({ status: 1, lines: ["workload failed (exit 4); nothing written"] });
    expect(readMachine()).toBeUndefined();
  });

  it("runs from the command line", () => {
    const cli = spawnSync(process.execPath, [script, "--idle-ms", "50"], {
      encoding: "utf8",
      env: { ...process.env, RACHETARI_HOME: home },
    });
    expect(cli.status).toBe(0);
    expect(cli.stdout).toContain("Vitest maxWorkers");
    const bad = spawnSync(process.execPath, [script, "--idle-ms", "0"], { encoding: "utf8" });
    expect(bad.status).toBe(2);
  });
});

describe("docs", () => {
  it("machine.md names every key baseline.mjs writes", () => {
    const doc = read("./machine.md");
    const keys = (obj: object, prefix = ""): string[] =>
      Object.entries(obj).flatMap(([k, v]) =>
        typeof v === "object" && v !== null
          ? keys(v as object, `${prefix}${k}.`)
          : [`${prefix}${k}`],
      );
    const m = buildMachine({ cores: 4, totalGb: 8, idleCpu: 5, idleFreeGb: 6, agent: null });
    for (const key of keys(m)) expect(doc, key).toContain(`\`${key}\``);
  });

  it("/setup runs the baseline when machine.json is missing", () => {
    expect(read("./SKILL.md")).toContain("baseline.mjs --if-missing");
  });
});

describe("--help (3.12)", () => {
  it("prints the options and that machine.json is outside the repo, and writes nothing", () => {
    const cli = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8" });
    expect(cli.status).toBe(0);
    expect(cli.stdout).toContain("--if-missing");
    expect(cli.stdout).toContain("OUTSIDE the repo");
    expect(() => readFileSync(join(home, "machine.json"), "utf8")).toThrow();
  });
});
