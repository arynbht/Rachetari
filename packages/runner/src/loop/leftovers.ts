import type { ProcessRunner } from "../pipeline/types.js";

export interface ProcInfo {
  pid: number;
  ppid: number;
  cmd: string;
  /** When it started (ms); undefined when the machine won't say. */
  startedAt?: number | undefined;
}

export interface Listener {
  pid: number;
  port: number;
}

/** The machine's process table, as far as the loop needs it. */
export interface ProcessTable {
  processes(): Promise<ProcInfo[]>;
  listeners(): Promise<Listener[]>;
  /** Stops the process and everything under it. */
  killTree(pid: number): Promise<void>;
}

/** A process a card left running (a dev server, Vite, Playwright), recorded by pid and port. */
export interface Leftover {
  pid: number;
  ports: number[];
  cmd: string;
}

export interface SweepResult {
  killed: number;
  /** Recorded processes still alive after the kill and one retry. */
  stillRunning: number[];
  /** Recorded ports something still listens on. */
  busyPorts: number[];
}

export const norm = (p: string): string =>
  p.split("\\").join("/").toLowerCase();
const MAX_DEPTH = 64;

/** Says whether a process is one of `roots` or sits under one, looking no further than `stop`. */
function under(
  roots: ReadonlySet<number>,
  now: ProcInfo[],
  stop: ReadonlySet<number> = new Set(),
): (pid: number) => boolean {
  const parent = new Map(now.map((p) => [p.pid, p.ppid]));
  return (pid) => {
    let cur: number | undefined = pid;
    for (let i = 0; i < MAX_DEPTH && cur !== undefined && cur > 0; i++) {
      if (roots.has(cur)) return true;
      if (stop.has(cur)) return false;
      cur = parent.get(cur);
    }
    return false;
  };
}

/** The command names this folder or something in it: `app.wt/T-1` is not `app.wt/T-10`. */
function namesFolder(cmd: string, folder: string): boolean {
  if (folder === "") return false;
  for (
    let at = cmd.indexOf(folder);
    at !== -1;
    at = cmd.indexOf(folder, at + 1)
  )
    if (!/[\w.-]/.test(cmd[at + folder.length] ?? "")) return true;
  return false;
}

/**
 * What a card left running: processes that were not there when the card started and
 * either run from the card's worktree or sit under a process the runner spawned for the
 * card. Nothing else is picked, so the owner's own processes are never touched, and
 * nothing under `others` (what the runner spawned for other cards) ever is.
 */
export function findLeftovers(a: {
  before: ReadonlySet<number>;
  now: ProcInfo[];
  listeners: Listener[];
  roots: ReadonlySet<number>;
  others?: ReadonlySet<number>;
  worktree: string;
  self: number;
}): Leftover[] {
  const wt = norm(a.worktree);
  // Windows reuses pids and keeps a dead parent's: a process older than the card can
  // look like the child of one the runner spawned. It never is, nor is anything under it.
  const mine = under(a.roots, a.now, a.before);
  const theirs = under(a.others ?? new Set(), a.now);
  return a.now
    .filter(
      (p) =>
        p.pid !== a.self &&
        !a.before.has(p.pid) &&
        !theirs(p.pid) &&
        (mine(p.pid) || namesFolder(norm(p.cmd), wt)),
    )
    .map((p) => ({
      pid: p.pid,
      cmd: p.cmd.slice(0, 200),
      ports: a.listeners.filter((l) => l.pid === p.pid).map((l) => l.port),
    }));
}

/**
 * Kills recorded leftovers, then checks they are gone and their ports are free; one
 * retry after `wait`. A pid now running a different command is someone else's: left alone,
 * and so is anything under `others`, asked afresh each time since cards keep spawning.
 */
export async function sweepLeftovers(
  table: ProcessTable,
  leftovers: Leftover[],
  wait: (ms: number) => Promise<void>,
  others: () => ReadonlySet<number> = () => new Set(),
): Promise<SweepResult> {
  if (leftovers.length === 0)
    return { killed: 0, stillRunning: [], busyPorts: [] };
  let live = await table.processes();
  const ours = (): Leftover[] => {
    const theirs = under(others(), live);
    const byPid = new Map(live.map((p) => [p.pid, p.cmd.slice(0, 200)]));
    return leftovers.filter(
      (l) => byPid.get(l.pid) === l.cmd && !theirs(l.pid),
    );
  };
  let targets = ours();
  const killed = targets.length;
  for (let attempt = 0; attempt < 2 && targets.length > 0; attempt++) {
    for (const l of targets) await table.killTree(l.pid);
    await wait(1_000);
    live = await table.processes();
    targets = ours();
  }
  const ports = new Set(leftovers.flatMap((l) => l.ports));
  const listeners = await table.listeners();
  const theirs = under(others(), live);
  const busyPorts = listeners
    .filter((l) => !theirs(l.pid))
    .map((l) => l.port)
    .filter((p, i, all) => ports.has(p) && all.indexOf(p) === i);
  return { killed, stillRunning: targets.map((l) => l.pid), busyPorts };
}

const asArray = <T>(v: T | T[] | null | undefined): T[] =>
  v == null ? [] : Array.isArray(v) ? v : [v];

function parseJson<T>(text: string): T[] {
  try {
    return asArray(JSON.parse(text) as T | T[]);
  } catch {
    return [];
  }
}

/** The real table: PowerShell on Windows, `ps` and `ss`/`lsof` elsewhere. */
export function createProcessTable(
  proc: ProcessRunner,
  platform: string = process.platform,
): ProcessTable {
  const run = (bin: string, args: string[], env?: Record<string, string>) =>
    proc.run({
      bin,
      args,
      cwd: process.cwd(),
      timeoutMs: 30_000,
      ...(env ? { env } : {}),
    });
  // UTF-8 out: in the console code page a "→" in any command line becomes 0x1A, and one
  // raw control character makes the whole JSON unreadable.
  const ps = (command: string) =>
    run("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $ProgressPreference = "SilentlyContinue"; ${command}`,
    ]);

  if (platform === "win32")
    return {
      async processes() {
        const r = await ps(
          "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine,@{n='StartedAt';e={if($_.CreationDate){([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()}}} | ConvertTo-Json -Compress",
        );
        return parseJson<{
          ProcessId: number;
          ParentProcessId: number;
          CommandLine: string | null;
          StartedAt: number | null;
        }>(r.stdout).map((p) => ({
          pid: p.ProcessId,
          ppid: p.ParentProcessId,
          cmd: p.CommandLine ?? "",
          startedAt: p.StartedAt ?? undefined,
        }));
      },
      async listeners() {
        const r = await ps(
          "Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object LocalPort,OwningProcess | ConvertTo-Json -Compress",
        );
        return parseJson<{ LocalPort: number; OwningProcess: number }>(
          r.stdout,
        ).map((l) => ({ pid: l.OwningProcess, port: l.LocalPort }));
      },
      async killTree(pid) {
        await run("taskkill", ["/T", "/F", "/PID", String(pid)]);
      },
    };

  const processes = async (): Promise<ProcInfo[]> => {
    // `lstart` in one 24-character form, in UTC: local time repeats an hour each autumn.
    const r = await run("ps", ["-A", "-o", "pid=,ppid=,lstart=,args="], {
      PATH: process.env.PATH ?? "",
      LC_ALL: "C",
      TZ: "UTC",
    });
    return parsePs(r.stdout);
  };
  return {
    processes,
    async listeners() {
      // `ss` is Linux-only and not always installed; macOS and slim images have `lsof`.
      const r = await run("ss", ["-ltnpH"]);
      if (r.code === 0) return parseSs(r.stdout);
      const l = await run("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn"]);
      return l.code === 0 ? parseLsof(l.stdout) : [];
    },
    async killTree(pid) {
      const all = await processes();
      const tree = [pid];
      for (let i = 0; i < tree.length; i++)
        for (const p of all) if (p.ppid === tree[i]) tree.push(p.pid);
      for (const p of tree.reverse()) {
        try {
          process.kill(p, "SIGKILL");
        } catch {
          continue;
        }
      }
    },
  };
}

/** `ps -o pid=,ppid=,lstart=,args=` lines; `lstart` is like `Thu Dec 25 03:26:20 2026`, in UTC. */
export function parsePs(out: string): ProcInfo[] {
  return out
    .split("\n")
    .map((l) => /^\s*(\d+)\s+(\d+)\s(.{24})\s+(.*)$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => {
      const t = Date.parse(`${m[3]} UTC`);
      return {
        pid: Number(m[1]),
        ppid: Number(m[2]),
        cmd: m[4] ?? "",
        startedAt: Number.isNaN(t) ? undefined : t,
      };
    });
}

/** `ss -ltnpH` lines: the local address's port, and each `pid=` on the line. */
export function parseSs(out: string): Array<{ pid: number; port: number }> {
  return out.split("\n").flatMap((l) => {
    const port = /:(\d+)\s/.exec(l)?.[1];
    return [...l.matchAll(/pid=(\d+)/g)].map((m) => ({
      pid: Number(m[1]),
      port: Number(port),
    }));
  });
}

/** `lsof -F pn` output: a `p<pid>` line, then one `n<address>:<port>` line per socket. */
export function parseLsof(out: string): Array<{ pid: number; port: number }> {
  const found: Array<{ pid: number; port: number }> = [];
  let pid = 0;
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n") && pid > 0) {
      const port = /:(\d+)$/.exec(line.trim())?.[1];
      if (port && !found.some((f) => f.pid === pid && f.port === Number(port)))
        found.push({ pid, port: Number(port) });
    }
  }
  return found;
}
