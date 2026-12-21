import {
  appendFile,
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import { dirname } from "node:path";

import type { RunState, StateStore } from "./types.js";

/** The real store: write `<path>.tmp-<pid>`, then rename over the target. */
export function createFileStore(): StateStore {
  return {
    async writeAtomic(path, text) {
      await mkdir(dirname(path), { recursive: true });
      const tmp = `${path}.tmp-${process.pid}`;
      await writeFile(tmp, text, "utf8");
      await rename(tmp, path);
    },
    async appendText(path, text) {
      await mkdir(dirname(path), { recursive: true });
      await appendFile(path, text, "utf8");
    },
    async readText(path) {
      try {
        return await readFile(path, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw e;
      }
    },
  };
}

/** Parses a state file; undefined for a missing or unusable one. */
export function parseRunState(text: string | undefined): RunState | undefined {
  if (!text) return undefined;
  try {
    const s = JSON.parse(text) as { v?: number; cards?: unknown };
    return s.v === 1 && Array.isArray(s.cards)
      ? (s as unknown as RunState)
      : undefined;
  } catch {
    return undefined;
  }
}
