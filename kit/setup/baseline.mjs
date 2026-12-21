#!/usr/bin/env node
// `rachetari baseline` (refit work package 3.6): measures this machine into
// ~/.rachetari/machine.json, which says how many agents it runs while CPU and RAM
// stay under 80%, and how many Vitest workers each test run gets.
// CPU is read by sampling os.cpus() twice, on every platform: on Windows
// os.loadavg() is always 0.
// Usage: node baseline.mjs [--if-missing] [--workload "<command>"] [--idle-ms <n>] [--dry-run]
// Exit: 0 written or left as it is; 1 the workload failed, nothing written;
//       2 bad arguments, or a machine.json in a newer format (left as it is);
//       3 the heavy lock wasn't free for the workload.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, freemem, platform, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { clearInterval, setInterval } from "node:timers";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

import { describeHolder, rachetariHome, runLocked } from "./lock.mjs";

export const FORMAT_VERSION = 1;
export const LIMIT_PERCENT = 80;
// One agent's load when no workload was measured: two cores and 3 GB, about a
// Claude Code session plus the tests it runs.
export const ASSUMED_AGENT = { cores: 2, ramGb: 3 };
const GB = 1024 ** 3;

export const HELP = `baseline.mjs: measures this machine into ~/.rachetari/machine.json.
That file is OUTSIDE the repo (per device, never committed); say so when you report it.

Usage: node baseline.mjs [--if-missing] [--workload "<command>"] [--idle-ms <n>] [--dry-run] [--help]
  --if-missing   measure only when machine.json is missing; otherwise leave it as it is
  --workload     a command to measure one agent's real load (needs the heavy lock)
  --idle-ms      how long to sample idle CPU, in ms (default 3000)
  --dry-run      measure and print, write nothing
  --help         print this text
Exit: 0 written or left as it is; 1 the workload failed; 2 bad arguments or a newer
format; 3 the heavy lock wasn't free.`;

export const machinePath = () => join(rachetariHome(), "machine.json");

const round1 = (n) => Math.round(n * 10) / 10;

/** Busy and total CPU time summed over every core, from one os.cpus() reading. */
export function cpuTimes(list = cpus()) {
  let busy = 0;
  let total = 0;
  for (const { times } of list) {
    const all = times.user + times.nice + times.sys + times.idle + times.irq;
    total += all;
    busy += all - times.idle;
  }
  return { busy, total };
}

/** Percent of all cores busy between two cpuTimes() readings. */
export function cpuPercent(before, after) {
  const total = after.total - before.total;
  return total > 0 ? Math.min(100, Math.max(0, ((after.busy - before.busy) / total) * 100)) : 0;
}

/** CPU busy percent over `ms`, from two os.cpus() samples. */
export async function sampleCpu(ms) {
  const before = cpuTimes();
  await sleep(ms);
  return cpuPercent(before, cpuTimes());
}

const usedGb = () => (totalmem() - freemem()) / GB;

/**
 * Slots: how many agents fit while CPU and RAM stay under `limit` percent, at
 * least 1. `fits` is false when even one agent goes over.
 */
export function computeSlots({ totalGb, idleCpu, idleFreeGb, agentCpu, agentGb, limit = LIMIT_PERCENT }) {
  const cpuRoom = limit - idleCpu;
  const ramRoom = (totalGb * limit) / 100 - (totalGb - idleFreeGb);
  const raw = Math.floor(Math.min(cpuRoom / agentCpu, ramRoom / agentGb));
  return { slots: Math.max(1, raw), fits: raw >= 1 };
}

/** Vitest workers per test run: the cores free under `limit`, shared by the slots. */
export function vitestWorkers({ cores, idleCpu, slots, limit = LIMIT_PERCENT }) {
  return Math.max(1, Math.floor((cores * Math.max(0, limit - idleCpu)) / 100 / slots));
}

/** machine.json from measurements. `agent` is null when nothing was measured. */
export function buildMachine({ cores, totalGb, idleCpu, idleFreeGb, agent, workload = null, now = new Date() }) {
  const agentCpu = agent?.cpuPercent ?? (ASSUMED_AGENT.cores / cores) * 100;
  const agentGb = agent?.ramGb ?? ASSUMED_AGENT.ramGb;
  const { slots, fits } = computeSlots({ totalGb, idleCpu, idleFreeGb, agentCpu, agentGb });
  return {
    version: FORMAT_VERSION,
    measured: now.toISOString(),
    platform: platform(),
    cores,
    ramGb: round1(totalGb),
    idle: { cpuPercent: Math.round(idleCpu), freeRamGb: round1(idleFreeGb) },
    agent: { cpuPercent: Math.round(agentCpu), ramGb: round1(agentGb), workload },
    limitPercent: LIMIT_PERCENT,
    slots,
    fits,
    vitest: { maxWorkers: vitestWorkers({ cores, idleCpu, slots }) },
  };
}

/** The machine.json on this device; undefined when missing, null when unreadable. */
export function readMachine(file = machinePath()) {
  if (!existsSync(file)) return undefined;
  try {
    const machine = JSON.parse(readFileSync(file, "utf8"));
    return typeof machine === "object" && machine !== null ? machine : null;
  } catch {
    return null;
  }
}

/** Runs the workload under the heavy lock and samples the machine every `everyMs`. */
async function measureWorkload(workload, { everyMs = 1000, waitMs }) {
  let peakCpu = 0;
  let peakUsed = usedGb();
  let last = cpuTimes();
  let timer;
  const sample = () => {
    const now = cpuTimes();
    peakCpu = Math.max(peakCpu, cpuPercent(last, now));
    peakUsed = Math.max(peakUsed, usedGb());
    last = now;
  };
  const { code, holder } = await runLocked(workload, {
    waitMs,
    onWait: (h) => console.log(`waiting for the heavy lock: ${describeHolder(h)}`),
    onSpawn: () => (timer = setInterval(sample, everyMs)),
  });
  clearInterval(timer);
  sample();
  return { code, holder, peakCpu, peakUsed };
}

function describe(machine, file, state) {
  const { agent, idle } = machine;
  const how = agent.workload
    ? `measured with: ${agent.workload}`
    : 'assumed: pass --workload "<command>" to measure';
  const lines = [
    `machine.json ${state}: ${file}`,
    `cores ${machine.cores}, RAM ${machine.ramGb} GB; at idle CPU ${idle.cpuPercent}%, free RAM ${idle.freeRamGb} GB`,
    `one agent: ${agent.cpuPercent}% CPU, ${agent.ramGb} GB RAM (${how})`,
    `slots: ${machine.slots} under ${machine.limitPercent}% CPU and RAM; Vitest maxWorkers ${machine.vitest.maxWorkers}`,
  ];
  if (!machine.fits)
    lines.push(`warning: one agent already goes over ${machine.limitPercent}% at this idle load; slots is 1 so work can still run`);
  if (idle.cpuPercent > 30 || idle.freeRamGb < machine.ramGb * 0.2)
    lines.push("warning: this machine doesn't look idle; re-run with nothing else open for a truer baseline");
  return lines;
}

function existing(file, ifMissing) {
  const machine = readMachine(file);
  if (machine === undefined) return undefined;
  if (machine?.version > FORMAT_VERSION)
    return { status: 2, lines: [`${file} is format ${machine.version}; this kit writes ${FORMAT_VERSION}. Left as it is: update the kit.`] };
  if (ifMissing && machine)
    return { status: 0, lines: [`machine.json present (measured ${machine.measured}, slots ${machine.slots}); left as it is: ${file}`] };
  return undefined;
}

/** The CLI: measures, then writes machine.json unless dryRun. Returns `{ status, lines, machine }`. */
export async function run({ ifMissing = false, workload, idleMs = 3000, dryRun = false, waitMs = 30 * 60_000 } = {}) {
  const file = machinePath();
  const kept = existing(file, ifMissing);
  if (kept) return kept;
  const idleCpu = await sampleCpu(idleMs);
  const idleFreeGb = freemem() / GB;
  let agent = null;
  if (workload) {
    const idleUsed = usedGb();
    const m = await measureWorkload(workload, { waitMs });
    if (m.code === null) return { status: 3, lines: [`heavy lock not free: ${describeHolder(m.holder)}; nothing written`] };
    if (m.code !== 0) return { status: 1, lines: [`workload failed (exit ${m.code}); nothing written`] };
    agent = { cpuPercent: Math.max(5, m.peakCpu - idleCpu), ramGb: Math.max(0.25, m.peakUsed - idleUsed) };
  }
  const machine = buildMachine({ cores: cpus().length, totalGb: totalmem() / GB, idleCpu, idleFreeGb, agent, workload: workload ?? null });
  const state = dryRun ? "would be written" : "written";
  if (!dryRun) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(machine, null, 2)}\n`);
  }
  return { status: 0, lines: describe(machine, file, state), machine };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        "if-missing": { type: "boolean" },
        workload: { type: "string" },
        "idle-ms": { type: "string" },
        "dry-run": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    }));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (values.help) {
    console.log(HELP);
    process.exit(0);
  }
  const idleMs = values["idle-ms"] === undefined ? undefined : Number(values["idle-ms"]);
  if (idleMs !== undefined && !(idleMs > 0)) {
    console.error("--idle-ms: a number of milliseconds above 0");
    process.exit(2);
  }
  const result = await run({ ifMissing: values["if-missing"], workload: values.workload, idleMs, dryRun: values["dry-run"] });
  for (const line of result.lines) console.log(line);
  process.exitCode = result.status;
}
