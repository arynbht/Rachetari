import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

interface Entry {
  name: string;
  discipline: string;
  why: string;
  files?: string[];
  words?: string[];
  when?: string;
}

const root = fileURLToPath(new URL("..", import.meta.url));
const library = join(root, "skills");
const read = (...p: string[]): string => readFileSync(join(...p), "utf8").replace(/\r\n/g, "\n");
const { skills } = JSON.parse(read(library, "map.json")) as { skills: Entry[] };
const names = [...new Set(skills.map((s) => s.name))];
const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => statSync(join(dir, f)).isFile());

/** Taken before the text-only rule (D-20), with scripts or repo files that were read then. */
const WITH_SCRIPTS = [
  "legal/data-inventory-mapping",
  "legal/dsar-processing",
  "legal/retention-schedule",
  "docs/native-writing",
];
/** Skills whose links to the parts we left out are dead; each says so under its frontmatter. */
const TRIMMED = ["accessibility/accessibility-engineering", "ui/hallmark", "ui/impeccable", "ui/taste"];

/** Upstream links to a sibling skill that isn't in the library. */
const KNOWN_DEAD = ["ui/emil-design-eng/SKILL.md -> ../choreograph/SKILL.md"];

describe("skills/map.json", () => {
  it("names folders that hold a SKILL.md, with a reason and a way to match", () => {
    for (const s of skills) {
      expect(existsSync(join(library, s.name, "SKILL.md")), s.name).toBe(true);
      expect(s.why, s.name).not.toBe("");
      expect([undefined, "screen", "redesign"], s.name).toContain(s.when);
      expect(Boolean(s.when ?? s.files?.length ?? s.words?.length), s.name).toBe(true);
      for (const w of s.words ?? []) expect(w, s.name).toBe(w.toLowerCase());
    }
  });

  it("covers every section of the checklist, and only those", () => {
    const sections = [...read(root, "kit/setup/templates/sections.md").matchAll(/^## (\S+) \(/gm)].map((m) => m[1]);
    expect(sections).toHaveLength(15);
    expect([...new Set(skills.map((s) => s.discipline))].sort()).toEqual(sections.sort());
  });

  it("gives a redesign card the four design skills, our process first", () => {
    expect(skills.filter((s) => s.when === "redesign").map((s) => s.name)).toEqual([
      "ui/redesign",
      "ui/impeccable",
      "ui/taste",
      "ui/emil-design-eng",
    ]);
  });
});

describe("the skills a card can name", () => {
  it.each([...names, "ui/hallmark"].filter((n) => !WITH_SCRIPTS.includes(n)))("%s is text only", (name) => {
    const dir = join(library, name);
    expect(filesUnder(dir).filter((f) => !/(\.md|(^|\/)LICENSE(\.txt)?)$/.test(f))).toEqual([]);
    const front = /^---\n([\s\S]*?)\n---\n/.exec(read(dir, "SKILL.md"))?.[1] ?? "";
    expect(front).toMatch(/^name:/m);
    expect(front).not.toMatch(/^hooks:/m);
  });

  it.each(TRIMMED)("%s says what was left out", (name) => {
    expect(read(library, name, "SKILL.md")).toMatch(/^---\n[\s\S]*?\n---\n\n> \*\*Rachetari copy\.\*\*/);
  });

  it("link only to files that are here, apart from the trimmed ones", () => {
    const dead = names
      .filter((n) => !TRIMMED.includes(n))
      .flatMap((n) => filesUnder(join(library, n)).map((f) => `${n}/${f}`))
      .filter((f) => f.endsWith(".md"))
      .flatMap((f) =>
        [...read(library, f).matchAll(/(?:\]\(|`)((?:\.\.?\/|references?\/)[\w./-]+\.md)/g)]
          .filter((m) => !existsSync(join(library, dirname(f), m[1] ?? "")))
          .map((m) => `${f} -> ${m[1]}`),
      );
    expect([...new Set(dead)]).toEqual(KNOWN_DEAD);
  });

  it("ui/redesign opens only files that are here", () => {
    const text = read(library, "ui/redesign/SKILL.md");
    const paths = [...text.matchAll(/`((?:impeccable|taste|emil-design-eng)\/[\w/-]+\.md)`/g)].map((m) => m[1] ?? "");
    expect(paths.length).toBeGreaterThan(5);
    expect(paths.filter((p) => !existsSync(join(library, "ui", p)))).toEqual([]);
  });

  it("the whole library stays under 2 MB", () => {
    const bytes = filesUnder(library).reduce((sum, f) => sum + statSync(join(library, f)).size, 0);
    console.log(`skills library: ${Math.round(bytes / 1024)} KB`);
    expect(bytes).toBeLessThan(2 * 1024 * 1024);
  });
});
