import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkCard, MAX_CRITERIA, MAX_FILES, parseCard } from "./index.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const repoFile = (p: string) => readFileSync(join(root, p), "utf8");

const V2 = `---
format: 2
id: T-0100
status: ready # approved
risk: low
branch: card/T-0100
held_by: nobody
created: 2026-12-08
source: prompt
---
# T-0100 · feat(x): do the thing

## Why

It is missing.

## Assumptions

- The importer stays as it is.

## Acceptance criteria

- [ ] A1: Dates read back the same · check: \`pnpm test\`
- [x] A2: A long criterion that wraps onto a second line and a third,
      still one criterion · check:
      \`pnpm exec vitest run a.test.ts\`
      (all pass)
- [ ] A3: Not run here · check: \`manual\` UNTESTED

## Files in scope

- \`src/a.ts\`
- \`src/a.test.ts\`

## Out of scope

- The importer.

## Constraints

- No new dependencies.

## Skills

- \`testing/tdd\`: dates.

## Stop and ask

- The importer needs a change.

## Next step

Start at A1.

## Decisions

- 2026-12-08: chose X, because Y.

## Questions for me

- [ ] Which zone should the export use, and should it
  be configurable per user? — Recommended: UTC. Options: local; per user.
- [x] Closed one? — Recommended: yes.
  Answer: yes

## Parked

- none

## Done

- [ ] Every criterion ticked
- [ ] Draft PR opened: #12

### Evidence

\`\`\`
## not a heading
ok
\`\`\`
`;

const codes = (r: { errors: { code: string }[] }) =>
  r.errors.map((e) => e.code);

describe("parseCard, v2", () => {
  const c = parseCard(V2);
  it("reads frontmatter and title", () => {
    expect(c.format).toBe(2);
    expect(c).toMatchObject({
      id: "T-0100",
      title: "feat(x): do the thing",
      status: "ready",
      risk: "low",
      heldBy: null,
      branch: "card/T-0100",
      pr: 12,
    });
  });
  it("reads depends_on from frontmatter, or the header's Depends on line", () => {
    expect(c.dependsOn).toEqual([]);
    const text = V2.replace(
      "held_by: nobody",
      "held_by: nobody\ndepends_on: [T-0012, T-0013]",
    );
    expect(parseCard(text).dependsOn).toEqual(["T-0012", "T-0013"]);
    expect(
      checkCard(text).warnings.some((w) => w.code === "frontmatter-unknown"),
    ).toBe(false);
    // WorkStep's cards: "Gate: needs you (auth). Depends on: T-0026, T-0028 (merged). ..."
    const head = parseCard(
      V2.replace(
        /(# T-0100 · [^\n]*\n)/,
        "$1\nGate: needs you (auth). Depends on: T-0026, T-0028 (merged). Estimated change: 350 lines.\n",
      ),
    );
    expect(head.dependsOn).toEqual(["T-0026", "T-0028"]);
  });
  it("keeps the check and state of a multi-line criterion", () => {
    expect(c.criteria.map((x) => x.id)).toEqual(["A1", "A2", "A3"]);
    expect(c.criteria[1]).toMatchObject({
      state: "ticked",
      check: "`pnpm exec vitest run a.test.ts` (all pass)",
    });
    expect(c.criteria[1]?.text).toContain("still one criterion");
  });
  it("keeps the UNTESTED mark", () => {
    expect(c.criteria[2]).toMatchObject({ state: "untested", check: "manual" });
  });
  it("joins a multi-line question and splits off its answer", () => {
    expect(c.questions).toHaveLength(2);
    expect(c.questions[0]).toMatchObject({ open: true, answer: null });
    expect(c.questions[0]?.text).toContain("be configurable per user?");
    expect(c.questions[1]).toMatchObject({ open: false, answer: "yes" });
  });
  it("ignores headings inside fenced code", () => {
    expect(c.evidence).toContain("## not a heading");
    expect(c.sections.map((s) => s.name)).not.toContain("not a heading");
  });
});

describe("checkCard, v2", () => {
  it("accepts a good card", () => {
    const r = checkCard(V2);
    expect(r.errors).toEqual([]);
    expect(r).toMatchObject({ ok: true, approved: true, format: 2 });
  });
  it("names a missing heading", () => {
    const r = checkCard(V2.replace("## Constraints", "## Limits"));
    expect(r.errors).toContainEqual(
      expect.objectContaining({
        code: "heading-missing",
        message: 'missing heading "## Constraints"',
      }),
    );
  });
  it("requires Assumptions in v2", () => {
    const r = checkCard(V2.replace("- The importer stays as it is.", ""));
    expect(codes(r)).toContain("assumptions-empty");
    expect(
      codes(checkCard(V2.replace("## Assumptions", "## Notes"))),
    ).toContain("heading-missing");
  });
  it("reads a ticked-off 'None.' as nothing to ask", () => {
    const asks = (q: string) =>
      parseCard(`# T-0001 · x\n\n## Questions for me\n\n- [ ] ${q}\n`).questions
        .length;
    expect(["None.", "none", "(none)", "(None.)"].map(asks)).toEqual([
      0, 0, 0, 0,
    ]);
    expect(asks("None of these fit, which one?")).toBe(1);
  });
  it("flags empty criteria and a criterion with no check", () => {
    const none = V2.replace(/- \[.\] A[\s\S]*?(?=## Files)/, "");
    expect(codes(checkCard(none))).toContain("criteria-empty");
    const r = checkCard(V2.replace(" · check: `pnpm test`", ""));
    expect(r.errors).toContainEqual(
      expect.objectContaining({ code: "criteria-no-check" }),
    );
    expect(
      r.errors.find((e) => e.code === "criteria-no-check")?.message,
    ).toMatch(/^A1 has no check/);
  });
  it("flags a criterion that is not in the A<n> shape", () => {
    expect(codes(checkCard(V2.replace("- [ ] A1:", "- [ ] 1)")))).toContain(
      "criteria-shape",
    );
  });
  it("flags files in scope that are prose, empty, or unquoted", () => {
    const sec = (body: string) =>
      V2.replace(
        /## Files in scope\n\n[\s\S]*?\n\n## Out/,
        `## Files in scope\n\n${body}\n\n## Out`,
      );
    expect(codes(checkCard(sec("Edit src/a.ts only.")))).toContain(
      "files-not-list",
    );
    expect(codes(checkCard(sec("")))).toContain("files-empty");
    expect(codes(checkCard(sec("- src/a.ts")))).toContain("files-path");
  });
  it("checks status and risk values", () => {
    const s = checkCard(V2.replace("status: ready", "status: wip"));
    expect(s.errors.find((e) => e.code === "status-value")?.message).toBe(
      'status "wip" is not one of draft | ready | in progress | blocked | done',
    );
    const r = checkCard(V2.replace("risk: low", "risk: medium"));
    expect(codes(r)).toContain("risk-value");
  });
  it("names a missing frontmatter key and an id mismatch", () => {
    const r = checkCard(
      V2.replace("risk: low\n", "").replace("id: T-0100", "id: T-0101"),
    );
    expect(r.errors.map((e) => e.message)).toEqual(
      expect.arrayContaining([
        'frontmatter is missing "risk:"',
        "frontmatter id T-0101 does not match title T-0100",
      ]),
    );
  });
  it("warns about files past the cap /plan uses, not before it (trial F42)", () => {
    // Read as text: the kit is plain JavaScript outside this package.
    const plan = repoFile("kit/setup/templates/skills/plan/plan.mjs");
    expect(plan).toContain(
      `LIMITS = { files: ${MAX_FILES}, criteria: ${MAX_CRITERIA},`,
    );
    const withFiles = (n: number) =>
      V2.replace(
        /## Files in scope\n\n[\s\S]*?\n\n## Out/,
        `## Files in scope\n\n${"- `src/a.ts`\n".repeat(n)}\n## Out`,
      );
    const warned = (n: number) =>
      checkCard(withFiles(n)).warnings.map((w) => w.code);
    expect(warned(MAX_FILES)).not.toContain("files-many");
    expect(warned(MAX_FILES + 1)).toContain("files-many");
  });
  it("warns, without failing, on size and open questions", () => {
    const many = V2.replace(
      "- [ ] A3:",
      "- [ ] A4: d · check: `x`\n- [ ] A5: d · check: `x`\n- [ ] A6: d · check: `x`\n- [ ] A3:",
    );
    const r = checkCard(many);
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["criteria-many", "questions-open"]),
    );
  });
});

describe("v1 fixtures from the repo", () => {
  it("parses the shell's copy-all fixtures with their multi-line criteria", () => {
    for (const f of ["T-0044", "T-0090"]) {
      const text = repoFile(`apps/desktop/test/fixtures/copy-all/${f}.CARD.md`);
      const c = parseCard(text);
      expect(c.format).toBe(1);
      expect(c.id).toBe(f);
      expect(c.criteria.length).toBeGreaterThan(0);
      for (const a of c.criteria)
        expect(a.check, `${f} ${a.id}`).not.toBeNull();
    }
  });
  it("keeps checks of the wrapped criteria in a finished card (T-0030)", () => {
    const c = parseCard(repoFile("cards/done/T-0030.md"));
    expect(c.criteria.map((a) => a.id)).toEqual(["A1", "A2", "A3", "A4", "A5"]);
    expect(c.criteria[0]?.check).toContain("live-shell.test.ts");
    expect(c.criteria[1]?.check).toContain("paste each run's output");
    expect(c.criteria[4]?.state).toBe("unticked");
    expect(c.status).toBe("done");
  });
  it("checks a v1 card as v1: valid, with v2-only gaps as warnings", () => {
    const r = checkCard(
      repoFile("apps/desktop/test/fixtures/copy-all/T-0090.CARD.md"),
    );
    expect(r.errors).toEqual([]);
    expect(r.format).toBe(1);
    expect(r.warnings.map((w) => w.heading)).toEqual(
      expect.arrayContaining(["Assumptions"]),
    );
  });
  it("reports the unfilled templates as invalid", () => {
    for (const p of ["cards/TEMPLATE.md", "kit/setup/templates/CARD.md"]) {
      const r = checkCard(repoFile(p));
      expect(r.format).toBe(2);
      expect(r.ok, p).toBe(false);
      expect(codes(r)).toEqual(
        expect.arrayContaining(["criteria-placeholder", "files-empty"]),
      );
    }
  });
});

describe("angle brackets in a criterion", () => {
  const withA1 = (text: string) =>
    V2.replace("A1: Dates read back the same", `A1: ${text}`);
  it("accepts them inside code, where they are part of the criterion", () => {
    for (const text of [
      "a button named `Machine taken: <exercise name>` is present",
      "`vite dev` serves `/api/<name>` from `api/<name>.ts`",
    ])
      expect(codes(checkCard(withA1(text))), text).toEqual([]);
  });
  it("still rejects an unfilled placeholder", () => {
    for (const text of ["<what must be true>", "`<what must be true>`"])
      expect(codes(checkCard(withA1(text))), text).toEqual([
        "criteria-placeholder",
      ]);
  });
});

describe("checkCard input", () => {
  it("reads a path, and reports an unreadable one", () => {
    const dir = mkdtempSync(join(tmpdir(), "card-"));
    const file = join(dir, "CARD.md");
    writeFileSync(file, V2);
    expect(checkCard(file).ok).toBe(true);
    expect(codes(checkCard(join(dir, "nope.md")))).toEqual(["unreadable"]);
  });
  it("never throws on junk", () => {
    expect(checkCard("not a card\nat all").ok).toBe(false);
    expect(checkCard("---\nbroken\n").errors.map((e) => e.code)).toEqual(
      expect.arrayContaining(["frontmatter-unclosed"]),
    );
  });
});
