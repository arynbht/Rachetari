import { describe, expect, it } from "vitest";

import {
  markCardDone,
  parkedLines,
  withParked,
  withStatusDone,
} from "./mark-done.js";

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
  const world = (text: string, commitCode = 0, backlog?: string) => {
    const calls: string[] = [];
    const file = { text, backlog };
    const isBacklog = (p: string) => p.endsWith("BACKLOG.md");
    const deps = {
      fs: {
        exists: () => Promise.resolve(true),
        readText: (p: string) => {
          const t = isBacklog(p) ? file.backlog : file.text;
          return t === undefined
            ? Promise.reject(new Error("ENOENT"))
            : Promise.resolve(t);
        },
        writeText: (p: string, t: string) => {
          if (isBacklog(p)) file.backlog = t;
          else file.text = t;
          return Promise.resolve();
        },
      },
      now: () => Date.UTC(2026, 11, 26),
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
    const mark = (toBacklog = false) =>
      markCardDone(
        deps as unknown as Parameters<typeof markCardDone>[0],
        { cardPath: "cards/T-0001.md", cardId: "T-0001" },
        "/wt",
        toBacklog,
      );
    return { file, calls, mark };
  };

  it("commits only the card, once, and gives its title", async () => {
    const w = world(v2("ready"));
    expect(await w.mark()).toEqual({ title: "feat: a thing", parked: [] });
    expect(await w.mark()).toEqual({ title: "feat: a thing", parked: [] });
    expect(w.file.text).toBe(v2("done"));
    expect(w.calls).toEqual(["commit -m card T-0001: done -- cards/T-0001.md"]);
  });

  it("puts the card back when the commit is refused, so the merge stays clean", async () => {
    const w = world(v2("ready"), 1);
    await w.mark();
    expect(w.file.text).toBe(v2("ready"));
  });

  const NOTE = "- 2026-12-26 The chart is slow · seen on T-0001";
  const noted = `${v2("ready")}\n## Parked\n\n- The chart is slow\n`;
  const LIST = "# Backlog\n\n## Parked\n\n- an old note\n";

  it("puts the card's parked notes in BACKLOG.md with the same commit, once", async () => {
    const w = world(noted, 0, LIST);
    expect((await w.mark(true)).parked).toEqual([NOTE]);
    await w.mark(true);
    expect(w.file.backlog).toBe(`${LIST}${NOTE}\n`);
    expect(w.calls).toEqual([
      "commit -m card T-0001: done -- cards/T-0001.md BACKLOG.md",
    ]);
  });

  it("leaves BACKLOG.md alone for a PR, and hands the notes back", async () => {
    const w = world(noted, 0, LIST);
    expect((await w.mark()).parked).toEqual([NOTE]);
    expect(w.file.backlog).toBe(LIST);
  });

  it("puts both files back when the commit is refused", async () => {
    const w = world(noted, 1, LIST);
    await w.mark(true);
    expect(w.file).toEqual({ text: noted, backlog: LIST });
  });
});

describe("parked notes", () => {
  it("dates a note and names its card, keeps a full one, and drops the empty answers", () => {
    const card = `${v2("ready")}\n## Parked\n\n- none\n- 2026-12-01 [tool] x · seen on T-0009\n- y\n`;
    expect(parkedLines(card, "T-0001", Date.UTC(2026, 11, 26))).toEqual([
      "- 2026-12-01 [tool] x · seen on T-0009",
      "- 2026-12-26 y · seen on T-0001",
    ]);
  });

  it("adds them at the end of Parked, before the next section", () => {
    expect(withParked("## Parked\n\n- a\n\n## Done\n- z\n", ["- b"])).toBe(
      "## Parked\n\n- a\n- b\n\n## Done\n- z\n",
    );
    expect(withParked("## Parked\r\n", ["- b"])).toBe(
      "## Parked\r\n\r\n- b\r\n",
    );
    expect(withParked("# No such list\n", ["- b"])).toBeUndefined();
  });
});
