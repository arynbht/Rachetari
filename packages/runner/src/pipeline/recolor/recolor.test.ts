import { describe, expect, it } from "vitest";

import { filesOfPatch, judgeRedesign, redesignVerdict } from "./recolor.js";

// The owner's gripe: a card for a full redesign came back as the old page in new colours.

const change = (path: string, before: string, after: string) => ({
  path,
  before,
  after,
});
const judge = (...files: ReturnType<typeof change>[]) => judgeRedesign(files);
const changed = (r: ReturnType<typeof judgeRedesign>) =>
  Object.entries(r.kinds)
    .filter(([, k]) => k.changed)
    .map(([name]) => name);
/** A patch with whole files in it, as `git diff -U1000000` prints. */
const patchOf = (path: string, before: string, after: string) =>
  [
    `diff --git a/${path} b/${path}`,
    "index 1..2 100644",
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1 +1 @@",
    ...before.split("\n").map((l) => `-${l}`),
    ...after.split("\n").map((l) => `+${l}`),
  ].join("\n");

const CSS = `
:root { --bg: #ffffff; --ink: #222; --accent: rebeccapurple; --radius: 8px; --line: hsl(0 0% 90%); }
body { font-family: Inter, sans-serif; font-size: 16px; line-height: 1.5; color: var(--ink); background: var(--bg); }
.page { max-width: 960px; margin: 0 auto; padding: 24px; }
.hero { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 64px 24px; }
.hero h1 { font-size: 40px; font-weight: 700; letter-spacing: -0.01em; }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
.card { padding: 16px; border: 1px solid var(--line); border-radius: var(--radius); box-shadow: 0 1px 2px rgba(0,0,0,.1); }
`;
const RECOLOURED = CSS.replace("#ffffff", "oklch(0.98 0.01 90)")
  .replace("#222", "color-mix(in oklab, var(--accent) 20%, black)")
  .replace("rebeccapurple", "tomato")
  .replace("hsl(0 0% 90%)", "#e8dcc8")
  .replace("rgba(0,0,0,.1)", "rgb(80 40 0 / 0.2)")
  .replace("1px solid var(--line)", "1px solid var(--accent)");
const OVERHAUL_CSS = `
:root { --bg: #fffaf0; --ink: #1b1b1b; --line: #1b1b1b; }
body { font-family: "Fraunces", serif; font-size: 18px; line-height: 1.35; color: var(--ink); background: var(--bg); }
.page { display: grid; grid-template-columns: 220px 1fr; min-height: 100vh; }
.hero { grid-column: 1 / -1; position: relative; padding: 12vh 6vw 4vh; text-align: left; }
.hero h1 { font-size: clamp(56px, 9vw, 140px); font-weight: 400; letter-spacing: -0.04em; }
.cards { columns: 2; column-gap: 48px; }
.card { padding: 32px 0; border-top: 3px solid var(--line); break-inside: avoid; }
`;

describe("a redesign card that only got new colours is refused", () => {
  it("plain CSS, with a border and a shadow in new colours", () => {
    const r = judge(change("src/app.css", CSS, RECOLOURED));
    expect(r.redesigned).toBe(false);
    expect(changed(r)).toEqual([]);
    expect(r.kinds.shape.added).toEqual([]);
    expect(r.colours).toBeGreaterThan(2);
  });

  it("Tailwind colour classes, arbitrary ones and shadows too", () => {
    const old = `export const Hero = () => (
  <section className="flex flex-col gap-4 rounded-lg border border-gray-200 bg-white p-6 text-sm text-gray-900 shadow-md hover:bg-gray-50 dark:bg-gray-900">
    <h1 className={cn("text-2xl font-bold", big && "text-[#112233]")}>Hi</h1>
  </section>);`;
    const r = judge(
      change(
        "src/Hero.tsx",
        old,
        old
          .replaceAll("gray", "amber")
          .replace("bg-white", "bg-[oklch(0.9_0.1_80)]")
          .replace("#112233", "#aa5500")
          .replace("shadow-md", "shadow-md shadow-amber-500/20"),
      ),
    );
    expect(r.redesigned).toBe(false);
    expect(changed(r)).toEqual([]);
    expect(r.colours).toBeGreaterThan(5);
  });

  it("tokens only: CSS variables, shadcn channels and a theme file", () => {
    const css = `:root { --background: 0 0% 100%; --text-muted: var(--gray-500); --border: 214.3 31.8% 91.4%; --radius: 0.5rem; }`;
    const theme = `export const theme = { colors: { border: "#eee", text: { muted: "#777" } }, fontSize: { sm: "14px" }, borderRadius: { lg: "12px" } };`;
    const r = judge(
      change(
        "src/globals.css",
        css,
        css
          .replace("0 0% 100%", "39 50% 96%")
          .replace("gray-500", "stone-600")
          .replace("214.3 31.8% 91.4%", "30 20% 80%"),
      ),
      change(
        "src/theme.ts",
        theme,
        theme.replace("#eee", "#dcb").replace("#777", "sienna"),
      ),
    );
    expect(r.redesigned).toBe(false);
    for (const k of Object.values(r.kinds)) expect(k.added).toEqual([]);
  });

  it("a dark mode swapped in", () => {
    const dark = `${CSS}
@media (prefers-color-scheme: dark) {
  :root { --bg: #111; --ink: #eee; --line: #333; }
  .card { background: #1c1c1c; border-color: var(--line); }
}`;
    const r = judge(change("src/app.css", CSS, dark));
    expect(r.redesigned).toBe(false);
    expect(changed(r)).toEqual([]);
  });

  it("a recolor with one radius tweak, through a token or in twenty places", () => {
    const token = judge(
      change(
        "src/app.css",
        CSS,
        RECOLOURED.replace("--radius: 8px", "--radius: 14px"),
      ),
    );
    expect(token.redesigned).toBe(false);
    expect(token.kinds.shape.added).toEqual(["--radius:14px"]);
    const cards = Array.from(
      { length: 20 },
      (_, i) => `<i class="rounded-lg bg-red-${i}00" />`,
    ).join("\n");
    const many = judge(
      change(
        "src/a.html",
        cards,
        cards.replaceAll("rounded-lg", "rounded-2xl").replaceAll("red", "blue"),
      ),
    );
    expect(many.kinds.shape.added).toEqual([".rounded-2xl"]);
    expect(changed(many)).toEqual([]);
  });

  it("a recolor that gives the old sizes names", () => {
    const named = RECOLOURED.replace(
      ":root {",
      ":root { --space-4: 1rem; --space-6: 24px; --text-hero: 40px; ",
    )
      .replaceAll("16px;", "var(--space-4);")
      .replaceAll("24px;", "var(--space-6);")
      .replace("font-size: 40px", "font-size: var(--text-hero)");
    const r = judge(change("src/app.css", CSS, named));
    expect(changed(r)).toEqual([]);
  });

  it("the same rules and elements in another order, file or formatting", () => {
    const [a = "", b = ""] = [CSS.slice(0, 400), CSS.slice(400)];
    const cut = CSS.indexOf(".hero h1");
    expect(a.length + b.length).toBe(CSS.length);
    const r = judge(
      change("src/app.css", CSS, CSS.slice(cut)),
      change("src/base.css", "", CSS.slice(0, cut).replaceAll("; ", ";\n  ")),
    );
    for (const k of Object.values(r.kinds))
      expect(k.added.concat(k.removed)).toEqual([]);
  });

  it("a recolor that also adds a small new part and takes nothing away", () => {
    const page = `<main class="mx-auto max-w-3xl p-6"><h1 class="text-3xl font-bold">Hi</h1><p class="mt-2 text-gray-500">There</p></main>`;
    const r = judge(
      change(
        "src/index.html",
        page,
        page
          .replace("gray", "amber")
          .replace(
            "</h1>",
            `</h1><div class="absolute right-4 top-4 flex h-9 w-9 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium uppercase"><button>Dark</button></div>`,
          ),
      ),
    );
    expect(r.kinds.layout.added.length).toBeGreaterThan(3);
    expect(r.kinds.layout.changed).toBe(false);
    expect(r.redesigned).toBe(false);
  });
});

describe("a real overhaul passes", () => {
  it("in plain CSS", () => {
    const r = judge(change("src/app.css", CSS, OVERHAUL_CSS));
    expect(changed(r)).toEqual(
      expect.arrayContaining(["layout", "type", "spacing"]),
    );
    expect(r.redesigned).toBe(true);
  });

  it("in Tailwind", () => {
    const r = judge(
      change(
        "src/Page.tsx",
        `export const Page = () => (
  <main className="mx-auto flex max-w-3xl flex-col items-center gap-8 p-6">
    <section className="rounded-lg bg-white p-6 text-center shadow-md">
      <h1 className="text-3xl font-bold">Pots</h1>
      <p className="mt-2 text-gray-500">Made by hand</p>
      <Button className="mt-4">Buy</Button>
    </section>
    <ul className="grid grid-cols-3 gap-4">{pots.map((p) => <li key={p.id} className="rounded-lg border p-4"><Pot {...p} /></li>)}</ul>
  </main>);`,
        `export const Page = () => (
  <main className="grid min-h-screen grid-cols-12">
    <header className="col-span-4 sticky top-0 h-screen border-r-2 border-black px-10 py-16">
      <h1 className="font-serif text-8xl leading-none tracking-tight">Pots</h1>
      <p className="mt-auto text-xl italic">Made by hand</p>
    </header>
    <ol className="col-span-8 divide-y-2 divide-black">{pots.map((p) => <li key={p.id} className="flex items-end justify-between px-10 py-24"><Pot {...p} /></li>)}</ol>
    <footer className="col-span-12"><Button className="w-full rounded-none py-8">Buy</Button></footer>
  </main>);`,
      ),
    );
    expect(changed(r)).toEqual(
      expect.arrayContaining(["layout", "markup", "type", "spacing"]),
    );
    expect(r.redesigned).toBe(true);
  });

  it("when the page is written again in new files", () => {
    const r = judge(
      change("src/old.css", CSS, ""),
      change("src/new.css", "", OVERHAUL_CSS),
    );
    expect(r.redesigned).toBe(true);
  });
});

describe("the verdict", () => {
  it("says what is missing and what it found", () => {
    const v = redesignVerdict(patchOf("src/app.css", CSS, RECOLOURED));
    expect(v).toMatchObject({ judged: true, ok: false });
    expect(v.why).toMatch(/^Only colours changed\. The layout, page structure/);
    expect(v.why).toContain("rebuild it from DESIGN.md");
    expect(v.why).toMatch(
      /Found in the diff: \d+ new colour values; layout: nothing/,
    );
    const tweak = redesignVerdict(
      patchOf("a.css", CSS, RECOLOURED.replace("8px", "14px")),
    );
    expect(tweak.why).toContain("the old design with small changes");
    expect(tweak.why).toContain("`--radius:14px`");
  });

  it("refuses a redesign that changed no style or markup, and leaves other interfaces to the reviewer", () => {
    expect(redesignVerdict("")).toMatchObject({ judged: true, ok: false });
    expect(redesignVerdict(patchOf("ios/Home.swift", "a", "b"))).toMatchObject({
      judged: false,
    });
  });

  it("reads past binary, minified, generated, mock-up and broken files", () => {
    const noise = [
      "diff --git a/logo.svelte b/logo.svelte\nBinary files a/logo.svelte and b/logo.svelte differ",
      "diff --git a/x.css b/y.css\nsimilarity index 100%\nrename from x.css\nrename to y.css",
      patchOf("public/app.min.css", CSS, OVERHAUL_CSS),
      patchOf("src/theme.gen.ts", CSS, OVERHAUL_CSS),
      patchOf("design/directions/a.html", CSS, OVERHAUL_CSS),
      patchOf(
        "src/big.css",
        "",
        `${"a{top:1px}".repeat(900)}\n${OVERHAUL_CSS}`,
      ),
      patchOf("src/odd.css", "{{{((('", '}}}""/* .a { color: }'),
      patchOf("src/odd.tsx", "<div className={cn('a", "<a <b {`${`"),
      "@@ garbage",
      "+++ ",
    ].join("\n");
    expect(redesignVerdict(noise)).toMatchObject({ judged: true, ok: false });
  });

  it("reads new, deleted and quoted paths", () => {
    const files = filesOfPatch(
      [
        'diff --git "a/s\\303.css" "b/s\\303.css"',
        "--- /dev/null",
        '+++ "b/s\\303.css"',
        "@@ -0,0 +1 @@",
        "+a",
        "diff --git a/b.css b/b.css",
        "--- a/b.css",
        "+++ /dev/null",
        "@@ -1 +0,0 @@",
        "--- a comment",
      ].join("\r\n"),
    );
    expect(files).toEqual([
      { path: "s\\303.css", before: "", after: "a" },
      { path: "b.css", before: "-- a comment", after: "" },
    ]);
  });
});
