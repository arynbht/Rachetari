// A personal-state JSON file (repos.json, settings.json) read and written so that a bad
// file is never lost: reading one never throws, and the first save after it moves the
// bad file aside instead of writing over it. Saves go to a temp file and are renamed
// into place, so a crash mid-write leaves the old file whole.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import type { ZodType } from "zod";

export type StoreRead<T> =
  | { kind: "missing"; value: T }
  | { kind: "ok"; value: T }
  | { kind: "bad"; value: T; reason: string };

/** Read `file` against `schema`; a missing or bad file reads as `fallback`. */
export async function readStore<T>(
  file: string,
  schema: ZodType<T>,
  fallback: () => T,
): Promise<StoreRead<T>> {
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT")
      return { kind: "missing", value: fallback() };
    throw err;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    return { kind: "bad", value: fallback(), reason: (err as Error).message };
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success)
    return { kind: "bad", value: fallback(), reason: parsed.error.message };
  return { kind: "ok", value: parsed.data };
}

/** Move a bad file to `<file>.bad-<time>` and return that path. */
export async function setAside(
  file: string,
  now = new Date(),
): Promise<string> {
  const to = `${file}.bad-${now.toISOString().replace(/[:.]/g, "-")}`;
  await rename(file, to);
  return to;
}

/** Write `value` as JSON through a temp file renamed into place. */
export async function writeStore(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2), "utf8");
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

/** Save over what `read` found: a bad file is set aside first, never overwritten. */
export async function saveStore<T>(
  file: string,
  read: StoreRead<T>,
  value: T,
): Promise<void> {
  if (read.kind === "bad") {
    const kept = await setAside(file);
    console.warn(
      `${file} could not be read (${read.reason}); kept it as ${kept}`,
    );
  }
  await writeStore(file, value);
}
