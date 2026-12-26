import { describe, expect, it } from "vitest";

import { fileKind, readDesign } from "./read-file.js";

const keys = (path: string, text: string) =>
  readDesign(path, text)
    .filter((f) => f.kind !== "colour")
    .map((f) => `${f.kind} ${f.key}`);

describe("what a file says about the look", () => {
  it("knows style, markup and theme files from the rest", () => {
    expect(
      [
        "src/a.scss",
        "src/A.vue",
        "tailwind.config.js",
        "src/api.ts",
        "src/A.test.tsx",
        "dist/a.css",
        "app/Home.kt",
      ].map(fileKind),
    ).toEqual([
      "style",
      "markup",
      "theme",
      undefined,
      undefined,
      undefined,
      "unread",
    ]);
  });

  it("reads one value written two ways as the same", () => {
    expect(keys("a.css", ".a{padding:1rem 0px;border:1PX solid Red}")).toEqual(
      keys("a.css", ".a { padding: 16px 0; border: 1px solid #00f; }"),
    );
  });

  it("reads @apply, nested rules, comments and SCSS variables", () => {
    expect(
      keys(
        "a.scss",
        `// .x { top: 1px; }
$gap-lg: 32px; /* .y { left: 2px } */
.a { @apply flex p-4 text-red-500; &:hover { gap: $gap-lg; } background: url("a;b.png"); }`,
      ),
    ).toEqual([
      "spacing $gap-lg:32px",
      "spacing gap:$gap-lg",
      "layout .flex",
      "spacing .p-4",
    ]);
  });

  it("reads style attributes, style objects, styled blocks and <style>", () => {
    expect(
      keys("a.tsx", `<p style={{ padding: 16, color: "red" }}>x</p>`),
    ).toEqual(["spacing padding:16px", "markup <^+p>", "markup <^+$>"]);
    expect(
      keys("a.tsx", "const B = styled.div`display: grid; color: red;`;"),
    ).toEqual(["layout display:grid"]);
    expect(
      keys(
        "a.vue",
        `<style scoped>.a{float:left}</style><b style="top: 0">x</b>`,
      ),
    ).toContain("layout float:left");
  });

  it("reads a theme's groups, lists included", () => {
    expect(
      keys(
        "theme.ts",
        `export default { fontSize: { sm: ["14px", { lineHeight: 1.5 }] }, fontFamily: { sans: ["Inter"] }, borderRadius: { lg: "12px" }, colors: { border: "red" } }`,
      ),
    ).toEqual([
      "type fontSize.sm:14px",
      "type line-height:1.5px",
      "type fontFamily.sans:inter",
      "shape borderRadius.lg:12px",
    ]);
  });

  it("counts a class that is also a word only inside a class list", () => {
    expect(
      keys(
        "a.tsx",
        `const base = "gap-2 md:grid-cols-3"; // hidden table
const t = useState<Row>(a<b); <p className={on ? "hidden" : "block"}>flex</p>`,
      ),
    ).toEqual([
      "layout .hidden",
      "layout .block",
      "spacing .gap-2",
      "layout .md:grid-cols-3",
      "markup <^+p>",
      "markup <^+$>",
    ]);
  });

  it("tells a size from a colour in a class with the same prefix", () => {
    expect(
      keys(
        "a.html",
        `<i class="text-sm text-red-500 text-[14px] text-[#fff] border-2 border-red-500 shadow-lg shadow-red-500 shadow-[0_1px_2px_#000]">`,
      ).slice(0, 5),
    ).toEqual([
      "type .text-sm",
      "type .text-[14px]".replace("[14px]", "14px"),
      "shape .border-2",
      "shape .shadow-lg",
      "shape .shadow-0 1px 2px <c>",
    ]);
  });

  it("reads elements as neighbours, void and self-closed ones too", () => {
    expect(
      keys("a.html", "<main><h1>A</h1>text<br><img src=a><p>b</p></main>"),
    ).toEqual([
      "markup <^+main>",
      "markup <^+h1>",
      "markup <^+$>",
      "markup <h1+br>",
      "markup <br+img>",
      "markup <img+p>",
      "markup <^+$>",
      "markup <p+$>",
    ]);
  });
});
