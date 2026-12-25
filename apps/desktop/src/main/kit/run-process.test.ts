import { describe, expect, it } from "vitest";

import { isRunCommand, RunProcesses } from "./run-process";

const at = (ms: number) => new Date(ms).toISOString();
const NOW = Date.parse("2026-12-25T12:00:00Z");
const MIN = 60_000;

function machine(...cmds: string[]) {
  const killed: number[] = [];
  let now = NOW;
  let looks = 0;
  const runs = new RunProcesses(
    {
      processes: () => {
        looks += 1;
        return Promise.resolve(
          cmds.map((cmd, i) => ({ pid: i, ppid: 0, cmd })),
        );
      },
      killTree: (pid) => {
        killed.push(pid);
        return Promise.resolve();
      },
    },
    () => now,
  );
  return {
    runs,
    killed,
    looks: () => looks,
    wait: (ms: number) => (now += ms),
  };
}

describe("isRunCommand", () => {
  it("knows a run by its command, however it was started", () => {
    for (const cmd of [
      "node /usr/local/bin/rachetari run --go",
      '"C:\\Program Files\\nodejs\\node.exe" "C:\\r\\packages\\cli\\dist\\bin.js" run C:\\app --resume --go',
      'node /r/packages/cli/dist/bin.js fast "tidy the footer" --go',
    ])
      expect(isRunCommand(cmd), cmd).toBe(true);
    for (const cmd of [
      "node /usr/local/bin/rachetari run",
      "node /r/packages/cli/dist/bin.js run /app --json",
      "node /r/packages/cli/dist/bin.js status --watch",
      "node /usr/bin/claude -p Then carry on with rachetari run --go",
      "bash -c node /usr/bin/rachetari run --go",
      "code /w/notes about rachetari run --go",
    ])
      expect(isRunCommand(cmd), cmd).toBe(false);
  });
});

describe("whether a run is alive", () => {
  it("believes a run that just spoke, and looks for one gone quiet", async () => {
    const m = machine("node /bin/zsh");
    expect(await m.runs.alive("/app", at(NOW - 10_000))).toBe(true);
    expect(m.looks()).toBe(0);
    expect(await m.runs.alive("/app", at(NOW - 5 * MIN))).toBe(false);
    await m.runs.alive("/app", at(NOW - 5 * MIN));
    expect(m.looks()).toBe(1);
    m.wait(2 * MIN);
    await m.runs.alive("/app", at(NOW - 5 * MIN));
    expect(m.looks()).toBe(2);
  });

  it("never calls a run gone when it can't tell", async () => {
    expect(await machine().runs.alive("/app", null)).toBe(true);
    const other = machine("node /usr/bin/rachetari run --go");
    expect(await other.runs.alive("/app", at(NOW - 5 * MIN))).toBe(true);
  });

  it("stops only the run whose command names the repo", async () => {
    const m = machine(
      "node /r/dist/bin.js run /w/app2 --go",
      "node /r/dist/bin.js run /w/app --cards T-1 --go",
      "vim /w/app",
    );
    expect(await m.runs.stop("/w/other")).toBe(false);
    expect(await m.runs.stop("/w/app")).toBe(true);
    expect(m.killed).toEqual([1]);
    // Stopped is stopped at once, until it says something new.
    expect(await m.runs.alive("/w/app", at(NOW - 1000))).toBe(false);
    m.wait(MIN / 2);
    expect(await m.runs.alive("/w/app", at(NOW + 1000))).toBe(true);
  });
});
