import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("./templates/skills/plan/looks.mjs", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "kit-looks-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const page = (css: string, body: string) => `<html><style>${css}</style><body>${body}</body></html>`;
const cards = `<main><h1>Hi</h1><ul><li>One</li><li>Two</li></ul></main>`;
const css = (ink: string, paper: string) => `
  :root { --ink: ${ink}; --gap: 1rem }
  body { color: var(--ink); background: ${paper}; font-family: Inter; line-height: 1.5 }
  ul { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--gap); padding: 0 }
  li { border-radius: 12px; padding: 1rem; box-shadow: 0 2px 8px ${ink} }`;
const files = {
  "old.html": page(css("#111", "#fff"), cards),
  "dark.html": page(css("oklch(0.9 0 0)", "rgb(10 10 10)"), cards),
  "ledger.html": page(
    `body { font: 400 18px/1.7 Georgia; max-width: 34rem; margin: 4rem 8vw }
     h1 { font-size: 5rem; letter-spacing: -0.03em } td { border-top: 1px solid; padding: 1.5rem 0 }`,
    `<header><h1>Hi</h1></header><table><tr><td>One</td></tr><tr><td>Two</td></tr></table>`,
  ),
};
for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
const run = (...args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" });

describe("telling a new design from a recolor", () => {
  it("calls new paint on the same page one design", () => {
    const r = run("dark.html", "--old", "old.html");
    expect(r.stdout).toContain("dark.html and the page today: 100% the same without colour");
    expect(r.status).toBe(1);
  });

  it("passes a page with its own layout, type and structure", () => {
    const r = run("ledger.html", "--old", "old.html");
    expect(r.stdout).toMatch(/ledger\.html and the page today: \d% the same/);
    expect(r.status).toBe(0);
  });

  it("says how to call it when there is nothing to compare", () => {
    expect(run("old.html").status).toBe(2);
  });
});
