import { describe, expect, it } from "vitest";

import { markCardDone, withStatusDone } from "./mark-done.js";

const v2 = (status: string) =>
  `---\nformat: 2\nid: T-0001\nstatus: ${status}\nrisk: low\n---\n# T-0001 · feat: a thing\n\n## Why\n\nstatus: not this one\n`;

describe("withStatusDone", () => {
  it("changes the card's own status line and nothing else", () => {
    expect(withStatusDone(v2("ready"))).toBe(v2("done"));
    expect(withStatusDone(v2("ready # draft | ready | done"))).toBe(
      v2("done # draft | ready | done"),
    );
    expect(withStatusDone(v2("in progress").replaceAll("\n", "\r\n"))).toBe(
      v2("done").replaceAll("\n", "\r\n"),
    );
  });

  it("leaves a file with no status line alone", () => {
    expect(withStatusDone("# T-0001 · a thing\n")).toBeUndefined();
  });
});

describe("markCardDone", () => {
  const world = (text: string, commitCode = 0) => {
    const calls: string[] = [];
    const file = { text };
    const deps = {
      fs: {
        exists: () => Promise.resolve(true),
        readText: () => Promise.resolve(file.text),
        writeText: (_: string, t: string) => {
          file.text = t;
          return Promise.resolve();
        },
      },
      git: {
        run: (a: string[]) => {
          calls.push(a.join(" "));
          return Promise.resolve({
            code: commitCode,
            stdout: "",
            stderr: "",
            timedOut: false,
          });
        },
      },
    };
    const mark = () =>
      markCardDone(
        deps as unknown as Parameters<typeof markCardDone>[0],
        { cardPath: "cards/T-0001.md", cardId: "T-0001" },
        "/wt",
      );
    return { file, calls, mark };
  };

  it("commits only the card, once, and gives its title", async () => {
    const w = world(v2("ready"));
    expect(await w.mark()).toBe("feat: a thing");
    expect(await w.mark()).toBe("feat: a thing");
    expect(w.file.text).toBe(v2("done"));
    expect(w.calls).toEqual(["commit -m card T-0001: done -- cards/T-0001.md"]);
  });

  it("puts the card back when the commit is refused, so the merge stays clean", async () => {
    const w = world(v2("ready"), 1);
    await w.mark();
    expect(w.file.text).toBe(v2("ready"));
  });
});
