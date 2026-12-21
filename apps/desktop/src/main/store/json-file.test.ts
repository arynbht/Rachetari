import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { RepoList } from "../../shared/ipc";
import { readStore, saveStore, writeStore } from "./json-file";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  vi.restoreAllMocks();
});
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "store-"));
  dirs.push(d);
  return d;
}
const none = () => [];

describe("personal-state JSON files", () => {
  it("reads a missing file as the fallback", async () => {
    const file = join(tempDir(), "repos.json");
    expect(await readStore(file, RepoList, none)).toEqual({
      kind: "missing",
      value: [],
    });
  });

  it("reads malformed JSON as bad, without throwing", async () => {
    const file = join(tempDir(), "repos.json");
    writeFileSync(file, "[{ not json");
    const read = await readStore(file, RepoList, none);
    expect(read.kind).toBe("bad");
    expect(read.value).toEqual([]);
  });

  it("reads a file that fails the schema as bad", async () => {
    const file = join(tempDir(), "repos.json");
    writeFileSync(file, JSON.stringify([{ path: 7 }]));
    expect((await readStore(file, RepoList, none)).kind).toBe("bad");
  });

  it("sets a bad file aside on save instead of writing over it", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dir = tempDir();
    const file = join(dir, "repos.json");
    const original = JSON.stringify([
      { path: "/a", name: "a", extra: { v: 2 } },
      "?",
    ]);
    writeFileSync(file, original);
    const read = await readStore(file, RepoList, none);
    await saveStore(file, read, [{ path: "/b", name: "b" }]);

    const kept = readdirSync(dir).filter((n) =>
      n.startsWith("repos.json.bad-"),
    );
    expect(kept).toHaveLength(1);
    expect(readFileSync(join(dir, kept[0] ?? ""), "utf8")).toBe(original);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual([
      { path: "/b", name: "b" },
    ]);
  });

  it("writes through a temp file and leaves none behind", async () => {
    const dir = tempDir();
    const file = join(dir, "nested", "settings.json");
    await writeStore(file, { theme: "light" });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ theme: "light" });
    expect(readdirSync(join(dir, "nested"))).toEqual(["settings.json"]);
  });
});
