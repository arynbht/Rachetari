import { describe, expect, it } from "vitest";

import {
  fileProblem,
  filesFrom,
  filesNamed,
  readRunAnswer,
  writeRunAnswer,
} from "./run-answer";

describe("an answer to a builder", () => {
  it("reads back what it wrote, with its files on a line of their own", () => {
    const answer = { text: "Yes.\nKeep the old name.", files: ["e2e/a.mjs"] };
    expect(writeRunAnswer(answer)).toBe(
      "Yes.\nKeep the old name.\nAllow files: e2e/a.mjs",
    );
    expect(readRunAnswer(writeRunAnswer(answer))).toEqual(answer);
    expect(writeRunAnswer({ text: " No. \r\n", files: [] })).toBe("No.");
  });

  it("reads an answer written by hand", () => {
    expect(
      readRunAnswer("Yes\nallow files: `src/a.ts`, src/b.ts\nand tidy it"),
    ).toEqual({ text: "Yes\n\nand tidy it", files: ["src/a.ts", "src/b.ts"] });
  });

  it("finds the files a question names, and only those", () => {
    expect(
      filesNamed(
        "Can I change `e2e/totals.mjs` and `a b.ts`, run `pnpm test` with `--fix`, and use `Date.now()`? `e2e/totals.mjs`",
      ),
    ).toEqual(["e2e/totals.mjs"]);
  });

  it("refuses a file outside the repo", () => {
    expect(filesFrom(" a.ts, ,a.ts,`b.ts`")).toEqual(["a.ts", "b.ts"]);
    for (const bad of ["/etc/x", "C:\\x.ts", "../x.ts", "a/../../x", "~/x"])
      expect(fileProblem(bad)).toContain("outside the repo");
    expect(fileProblem("src/[id]/page.tsx")).toBeNull();
  });
});
