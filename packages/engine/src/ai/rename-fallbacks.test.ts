import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  CALL_TIMEOUT_ENV,
  callTimeoutMinutes,
  OLD_CALL_TIMEOUT_ENV,
} from "./call-limit.js";
import { appendUsage, loadUsage, type UsageEntry } from "./usage.js";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe("the Rivetari → Rachetari rename", () => {
  it("reads the old call-timeout variable when the new one is unset", () => {
    expect(callTimeoutMinutes({ [OLD_CALL_TIMEOUT_ENV]: "7" })).toBe(7);
    expect(
      callTimeoutMinutes({
        [OLD_CALL_TIMEOUT_ENV]: "7",
        [CALL_TIMEOUT_ENV]: "3",
      }),
    ).toBe(3);
  });

  it("appends to .rachetari/ai-usage.log and reads the old log first", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rachetari-rename-"));
    dirs.push(dir);
    await mkdir(join(dir, ".rivetari"), { recursive: true });
    const old = { at: "old" } as unknown as UsageEntry;
    const fresh = { at: "new" } as unknown as UsageEntry;
    await writeFile(
      join(dir, ".rivetari", "ai-usage.log"),
      JSON.stringify(old),
    );
    await appendUsage(dir, fresh);
    expect(
      await readFile(join(dir, ".rachetari", "ai-usage.log"), "utf8"),
    ).toBe(`${JSON.stringify(fresh)}\n`);
    expect(await loadUsage(dir)).toEqual([old, fresh]);
  });
});
