import type { GitResult, PreflightDeps } from "./types.js";

export interface FakeOptions {
  files?: Record<string, string>;
  git?: Partial<GitResult>;
  cpu?: number;
  freeRamGb?: number;
  env?: Record<string, string>;
}

const norm = (p: string) => p.replace(/\\/g, "/");

/** In-memory deps for the tests. A path exists if it is a file or a folder of one. */
export function fakeDeps(o: FakeOptions = {}): PreflightDeps {
  const files = Object.fromEntries(
    Object.entries(o.files ?? {}).map(([k, v]) => [norm(k), v]),
  );
  return {
    fs: {
      exists: (p) =>
        Promise.resolve(
          Object.keys(files).some(
            (f) =>
              f === norm(p) || f.startsWith(`${norm(p).replace(/\/$/, "")}/`),
          ),
        ),
      readText: (p) => {
        const t = files[norm(p)];
        return t === undefined
          ? Promise.reject(new Error("ENOENT"))
          : Promise.resolve(t);
      },
    },
    git: {
      run: () =>
        Promise.resolve({
          code: 0,
          stdout: "",
          stderr: "",
          timedOut: false,
          ...o.git,
        }),
    },
    os: {
      platform: "win32",
      homedir: () => "C:/Users/me",
      cpuPercent: () => Promise.resolve(o.cpu ?? 10),
      freeRamGb: () => o.freeRamGb ?? 20,
    },
    env: o.env ?? {},
  };
}
