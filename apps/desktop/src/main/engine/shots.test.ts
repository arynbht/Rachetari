import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ShotsRequest } from "../../shared/ipc";
import { readShots } from "./shots";

let repo: string;
let dir: string;
beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "rachetari-shots-"));
  dir = join(repo, ".rachetari", "shots", "T-1");
  mkdirSync(dir, { recursive: true });
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

const names = async () => (await readShots(repo, "T-1")).map((s) => s.name);

describe("a card's saved pictures", () => {
  it("are read in file order, named from their files, and nothing else is", async () => {
    writeFileSync(join(dir, "2-old_check.png"), "b");
    writeFileSync(join(dir, "1-new-screen.png"), "a");
    writeFileSync(join(dir, "notes.txt"), "c");
    const shots = await readShots(repo, "T-1");
    expect(shots).toEqual([
      { name: "New screen", src: "data:image/png;base64,YQ==" },
      { name: "Old check", src: "data:image/png;base64,Yg==" },
    ]);
  });

  it("leaves out ones from before the last time they were taken", async () => {
    writeFileSync(join(dir, "gone.png"), "a");
    utimesSync(join(dir, "gone.png"), new Date(0), new Date(0));
    writeFileSync(join(dir, "here.png"), "b");
    writeFileSync(join(dir, "taken.json"), JSON.stringify({ at: Date.now() }));
    expect(await names()).toEqual(["Here"]);
  });

  it("never follows a link out of the folder", async () => {
    writeFileSync(join(repo, "secret.png"), "a");
    try {
      symlinkSync(join(repo, "secret.png"), join(dir, "link.png"));
    } catch {
      return; // Windows without the right to make links
    }
    expect(await names()).toEqual([]);
  });

  it("is empty for a card with none, and a path is not a card id", async () => {
    expect(await readShots(repo, "T-2")).toEqual([]);
    for (const cardId of ["../..", "a/b", ""])
      expect(ShotsRequest.safeParse({ repoPath: repo, cardId }).success).toBe(
        false,
      );
  });
});
