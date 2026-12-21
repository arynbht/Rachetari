import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { COMMANDS } from "./install.mjs";

// This repo runs its own kit. Its commands and the "How work is done here" section of
// CLAUDE.md are byte-for-byte copies of the kit's templates, so the repo can't drift
// onto an older process than the one /setup installs elsewhere (2026-12-21: four
// commands had drifted by 5 to 52 lines). To change one, change the kit's template and
// copy it over.
const root = fileURLToPath(new URL("..", import.meta.url));
const templates = join(root, "kit", "setup", "templates");
const read = (...p: string[]) => readFileSync(join(...p), "utf8").replace(/\r\n/g, "\n");

describe("the repo runs the kit's own copies", () => {
  it.each(COMMANDS)("/%s matches kit/setup/templates/skills", (name) => {
    const kitDir = join(templates, "skills", name);
    const repoDir = join(root, ".claude", "skills", name);
    const files = readdirSync(kitDir).sort();
    expect(readdirSync(repoDir).sort()).toEqual(files);
    for (const f of files) expect(read(repoDir, f), `${name}/${f}`).toBe(read(kitDir, f));
  });

  it.each(["builder", "reviewer"])("the runner's %s role file matches kit/setup/templates/agents", (role) => {
    expect(read(root, ".claude", "agents", `rachetari-${role}.md`)).toBe(read(templates, "agents", `${role}.md`));
  });

  it("CLAUDE.md starts with the kit's CLAUDE section, then only this repo's own sections", () => {
    const kit = read(templates, "CLAUDE-section.md");
    const text = read(root, "CLAUDE.md");
    expect(text.slice(0, kit.length)).toBe(kit);
    expect(text.slice(kit.length)).toMatch(/^(\n## [^\n]*\(this repo only\)\n[\s\S]*)?$/);
  });
});
