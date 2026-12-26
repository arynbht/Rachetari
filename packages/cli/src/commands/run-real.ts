import {
  access,
  appendFile,
  cp,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { cpus, freemem, homedir } from "node:os";
import { dirname } from "node:path";

import {
  createFileStore,
  createGhPrOpener,
  createGitRunner,
  createProcessRunner,
  createProcessTable,
  listPullRefs,
} from "@arynbht/rachetari-runner";

import type { RunEnv } from "./run.js";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const sample = () =>
  cpus().reduce(
    (a, c) => {
      const t = Object.values(c.times).reduce((x, y) => x + y, 0);
      return { idle: a.idle + c.times.idle, total: a.total + t };
    },
    { idle: 0, total: 0 },
  );

/** All-core busy percent over a short window. */
async function cpuPercent(): Promise<number> {
  const a = sample();
  await sleep(500);
  const b = sample();
  const total = b.total - a.total;
  return total <= 0 ? 0 : Math.round(100 * (1 - (b.idle - a.idle) / total));
}

/** The real set: real git, `claude -p` spawner, `gh pr create`, files in `.rachetari/`. */
export function createRealRunEnv(): RunEnv {
  const proc = createProcessRunner();
  return {
    fs: {
      exists: (p) =>
        access(p).then(
          () => true,
          () => false,
        ),
      readText: (p) => readFile(p, "utf8"),
      writeText: async (p, text) => {
        await mkdir(dirname(p), { recursive: true });
        await writeFile(p, text, "utf8");
      },
      symlink: (target, path, type) => symlink(target, path, type),
      isLink: (p) =>
        lstat(p).then(
          (s) => s.isSymbolicLink(),
          () => false,
        ),
      unlink: (p) => unlink(p),
      appendText: async (p, text) => {
        await mkdir(dirname(p), { recursive: true });
        await appendFile(p, text, "utf8");
      },
      realPath: (p) => realpath(p),
      makeDir: async (p) => {
        await mkdir(p, { recursive: true });
      },
      copyDir: (from, to) => cp(from, to, { recursive: true }),
      removeDir: (p) => rm(p, { recursive: true, force: true }),
      listDir: (p) =>
        readdir(p).catch((e: NodeJS.ErrnoException) => {
          if (e.code === "ENOENT") return [];
          throw e;
        }),
    },
    git: createGitRunner(),
    proc,
    prs: createGhPrOpener(proc, process.env),
    store: createFileStore(),
    os: {
      platform: process.platform,
      homedir,
      cpuPercent,
      freeRamGb: () => freemem() / 1024 ** 3,
    },
    env: process.env,
    now: () => Date.now(),
    platform: process.platform,
    out: (t) => process.stdout.write(t),
    err: (t) => process.stderr.write(t),
    procs: createProcessTable(proc),
    listPulls: (repo) => listPullRefs(proc, repo),
  };
}
