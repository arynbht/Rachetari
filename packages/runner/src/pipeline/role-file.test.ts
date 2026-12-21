import { describe, expect, it } from "vitest";
import { readRoleFile } from "./run-card.js";

const fsWith = (files: Record<string, string>) => ({
  readText: (p: string) =>
    p in files
      ? Promise.resolve(files[p] as string)
      : Promise.reject(new Error(`ENOENT ${p}`)),
});

describe("readRoleFile", () => {
  it("reads rachetari-<role>.md before a repo's own <role>.md", async () => {
    const fs = fsWith({
      "/r/.claude/agents/rachetari-builder.md": "runner builder",
      "/r/.claude/agents/builder.md": "the repo's own builder",
    });
    expect(await readRoleFile(fs, "/r", "builder")).toBe("runner builder");
  });

  it("falls back to <role>.md in a repo set up before the prefix", async () => {
    const fs = fsWith({ "/r/.claude/agents/reviewer.md": "old reviewer" });
    expect(await readRoleFile(fs, "/r", "reviewer")).toBe("old reviewer");
  });

  it("fails when neither file exists", async () => {
    await expect(readRoleFile(fsWith({}), "/r", "builder")).rejects.toThrow(
      "ENOENT /r/.claude/agents/builder.md",
    );
  });
});
