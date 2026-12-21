import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BANNED_PATH, loadBanned, OLD_BANNED_PATH } from "./banned.js";
import { findProtected } from "./protected.js";
import { readMarker } from "./review.js";
import { REVIEW_MARKER } from "./tier2-render.js";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const list = (id: string) =>
  JSON.stringify({
    version: 1,
    patterns: [
      { id, pattern: "eval\\(", files: "**/*.js", why: "x", source: "test" },
    ],
  });

describe("the Rivetari → Rachetari rename", () => {
  it("writes the new review marker and still reads the old one", () => {
    expect(REVIEW_MARKER).toBe("<!-- rachetari-judge-review");
    expect(
      readMarker("<!-- rivetari-judge-review round=2 verdict=approve -->"),
    ).toMatchObject({ round: 2, verdict: "approve" });
    expect(
      readMarker("<!-- rachetari-judge-review round=3 verdict=needs-human -->"),
    ).toMatchObject({ round: 3, verdict: "needs-human" });
  });

  it("reads the banned list from .rachetari/, else from .rivetari/", async () => {
    const dir = await mkdtemp(join(tmpdir(), "rachetari-rename-"));
    dirs.push(dir);
    await mkdir(join(dir, ".rivetari"), { recursive: true });
    await writeFile(join(dir, OLD_BANNED_PATH), list("old"));
    expect((await loadBanned(dir)).patterns.map((p) => p.id)).toEqual(["old"]);
    await mkdir(join(dir, ".rachetari"), { recursive: true });
    await writeFile(join(dir, BANNED_PATH), list("new"));
    expect((await loadBanned(dir)).patterns.map((p) => p.id)).toEqual(["new"]);
  });

  it("protects both state folders", () => {
    for (const path of [".rachetari/banned.json", ".rivetari/banned.json"])
      expect(
        findProtected([{ status: "M", path }], new Map(), false).map(
          (f) => f.reason,
        ),
      ).toEqual(["rachetari-state"]);
  });
});
