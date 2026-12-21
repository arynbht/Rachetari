import type { GitResult, GitRunner } from "../preflight/types.js";
import type {
  PipelineDeps,
  ProcessResult,
  ProcessRunner,
  ProcessSpec,
} from "./types.js";

const ok = (stdout = ""): GitResult => ({
  code: 0,
  stdout,
  stderr: "",
  timedOut: false,
});
export { ok };

/** Records calls; `rules` answer by the first matching predicate, else success. */
/** One fake git rule: when `args` match, answer with this result. */
export type GitRule = [
  (args: string[], cwd: string) => boolean,
  Partial<GitResult> | ((n: number) => Partial<GitResult>),
];

export function fakeGit(
  rules: GitRule[] = [],
) {
  const calls: Array<{ args: string[]; cwd: string }> = [];
  const git: GitRunner = {
    run(args, cwd) {
      calls.push({ args, cwd });
      const rule = rules.find(([m]) => m(args, cwd));
      const r = rule
        ? typeof rule[1] === "function"
          ? rule[1](calls.length)
          : rule[1]
        : {};
      return Promise.resolve({ ...ok(), ...r });
    },
  };
  return { git, calls };
}

export const claudeJson = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    result: "done",
    num_turns: 3,
    total_cost_usd: 0.25,
    usage: {
      input_tokens: 10,
      output_tokens: 5,
      cache_read_input_tokens: 100,
      cache_creation_input_tokens: 7,
    },
    ...o,
  });

/** A process runner whose answers come from `answer`; records every spec. */
export function fakeProc(
  answer: (s: ProcessSpec, n: number) => Partial<ProcessResult>,
) {
  const specs: ProcessSpec[] = [];
  const proc: ProcessRunner = {
    run(spec) {
      specs.push(spec);
      return Promise.resolve({ ...ok(), ...answer(spec, specs.length) });
    },
  };
  return { proc, specs };
}

export function fakePipelineDeps(
  git: GitRunner,
  proc: ProcessRunner,
  extra: Partial<PipelineDeps> = {},
): PipelineDeps {
  let t = 1_000;
  return {
    git,
    proc,
    fs: { readText: () => Promise.resolve("---\nname: x\n---\nRole rules.") },
    now: () => (t += 10),
    prs: {
      open: () =>
        Promise.resolve({
          ok: true as const,
          url: "https://example.test/pr/1",
        }),
    },
    env: {
      PATH: "/bin",
      DATABASE_URL: "postgres://secret",
      ANTHROPIC_API_KEY: "k",
    },
    ...extra,
  };
}

const slash = (p: string) => p.split("\\").join("/");

/**
 * In-memory link-capable fs for `PipelineDeps.fs`. `dirs` exist as folders; `symlink` and
 * `unlink` are recorded; `failSymlink` makes the link fail with that message.
 */
export function fakeLinkFs(
  o: { dirs?: string[]; failSymlink?: string } = {},
): NonNullable<PipelineDeps["fs"]> & {
  symlinks: Array<{ target: string; path: string; type: string }>;
  unlinked: string[];
  isLink(path: string): Promise<boolean>;
  unlink(path: string): Promise<void>;
} {
  const dirs = new Set((o.dirs ?? []).map(slash));
  const links = new Set<string>();
  const symlinks: Array<{ target: string; path: string; type: string }> = [];
  const unlinked: string[] = [];
  return {
    symlinks,
    unlinked,
    readText: () => Promise.resolve("---\nname: x\n---\nRole rules."),
    exists: (p) => Promise.resolve(dirs.has(slash(p)) || links.has(slash(p))),
    symlink: (target, path, type) => {
      if (o.failSymlink) return Promise.reject(new Error(o.failSymlink));
      symlinks.push({ target: slash(target), path: slash(path), type });
      links.add(slash(path));
      return Promise.resolve();
    },
    isLink: (p) => Promise.resolve(links.has(slash(p))),
    unlink: (p) => {
      unlinked.push(slash(p));
      links.delete(slash(p));
      return Promise.resolve();
    },
  };
}
