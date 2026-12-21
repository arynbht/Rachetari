import { describe, expect, it } from "vitest";

import {
  buildChangelog,
  LOG_FORMAT,
  nextTagName,
  parseLog,
  type PrRequest,
  type ReleaseDeps,
  renderChangelog,
  runRelease,
  tagCommands,
} from "./release.js";

const F = "\u001f";
const R = "\u001e";
const rec = (sha: string, parents: string, subject: string, body = "") =>
  `${sha}${F}${parents}${F}${subject}${F}${body}${R}\n`;

// Newest first, as git log prints.
const FIXTURE =
  rec(
    "c5",
    "c4 b9",
    "Merge pull request #114 from x/card/T-2",
    "Card T-2 done",
  ) +
  rec("c4", "c3", "Squashed thing (#113)", "Card id: T-9") +
  rec("b9", "c3", "T-2 step", "Card: cards/T-2-x.md\nCard id: T-2") +
  rec("c3", "c2", "loose commit") +
  rec(
    "c2",
    "c1 b1",
    "Merge pull request #110 from x/refit/1",
    "refit 1: a\n\nmore",
  ) +
  rec("b1", "c1", "T-1 work", "Card: cards/T-1-first.md");

const fakeDeps = (over: {
  branches?: string[];
  log?: string;
  tags?: string[];
}) => {
  const out: string[] = [];
  const err: string[] = [];
  const opened: PrRequest[] = [];
  const calls: string[] = [];
  const deps: ReleaseDeps = {
    git: {
      fetch: async () => {
        calls.push("fetch");
      },
      hasRemoteBranch: async (n) =>
        (over.branches ?? ["staging", "develop"]).includes(n),
      log: async (range) => {
        calls.push(`log ${range}`);
        return over.log ?? FIXTURE;
      },
      tags: async () => over.tags ?? [],
    },
    opener: {
      open: async (req) => {
        opened.push(req);
        return "https://github.com/o/r/pull/7";
      },
    },
    now: () => new Date("2026-12-08T10:00:00Z"),
    out: (l) => out.push(l),
    err: (l) => err.push(l),
  };
  return { deps, out, err, opened, calls };
};

describe("parseLog and buildChangelog", () => {
  it("parses records and counts parents", () => {
    const c = parseLog(FIXTURE);
    expect(c).toHaveLength(6);
    expect(c[0]).toMatchObject({ sha: "c5", parents: 2 });
    expect(c[2]?.body).toContain("Card id: T-2");
    expect(LOG_FORMAT).toContain("%H");
  });

  it("lists PRs and cards oldest first without repeats", () => {
    const log = buildChangelog(parseLog(FIXTURE));
    expect(log.prs).toEqual([
      { number: 110, title: "refit 1: a" },
      { number: 113, title: "Squashed thing" },
      { number: 114, title: "Card T-2 done" },
    ]);
    expect(log.cards.map((c) => c.id)).toEqual(["T-1-first", "T-2", "T-9"]);
    expect(log.otherCommits).toBe(1);
  });

  it("renders a body and says none when empty", () => {
    expect(renderChangelog(buildChangelog(parseLog(FIXTURE)))).toContain(
      "- #113 Squashed thing",
    );
    const empty = renderChangelog({ prs: [], cards: [], otherCommits: 0 });
    expect(empty.match(/- none/g)).toHaveLength(2);
  });
});

describe("nextTagName", () => {
  const d = new Date("2026-12-08T23:59:00Z");
  it("uses the date", () => expect(nextTagName(d, [])).toBe("v2026.12.08"));
  it("adds a suffix on collision", () => {
    expect(nextTagName(d, ["v2026.12.08"])).toBe("v2026.12.08-2");
    expect(nextTagName(d, ["v2026.12.08", "v2026.12.08-2"])).toBe(
      "v2026.12.08-3",
    );
    expect(nextTagName(d, ["v2026.12.07"])).toBe("v2026.12.08");
  });
  it("prints push commands only as text", () => {
    expect(tagCommands("v1")).toContain("git push origin v1");
  });
});

describe("runRelease", () => {
  it("is a dry run by default and opens nothing", async () => {
    const t = fakeDeps({});
    expect(await runRelease({}, t.deps)).toBe(0);
    expect(t.opened).toEqual([]);
    expect(t.out[0]).toContain("Dry run");
    expect(t.out.join("\n")).toContain("#114");
    expect(t.calls).toContain("log origin/staging..origin/develop");
  });

  it("opens develop -> staging with the changelog on --open", async () => {
    const t = fakeDeps({});
    expect(await runRelease({ open: true }, t.deps)).toBe(0);
    expect(t.opened).toHaveLength(1);
    expect(t.opened[0]).toMatchObject({ base: "staging", head: "develop" });
    expect(t.opened[0]?.body).toContain("#110 refit 1: a");
    expect(t.out.join("\n")).toContain("Not merged");
  });

  it("refuses without a staging branch and says how /setup makes it", async () => {
    const t = fakeDeps({ branches: ["develop"] });
    expect(await runRelease({ open: true }, t.deps)).toBe(1);
    expect(t.err.join("\n")).toMatch(/\/setup.*staging/);
    expect(t.opened).toEqual([]);
  });

  it("refuses without develop", async () => {
    const t = fakeDeps({ branches: ["staging"] });
    expect(await runRelease({}, t.deps)).toBe(1);
    expect(t.err.join("\n")).toContain("develop");
  });

  it("refuses when there is nothing to release", async () => {
    const t = fakeDeps({ log: "" });
    expect(await runRelease({ open: true }, t.deps)).toBe(1);
    expect(t.opened).toEqual([]);
  });

  it("reports a failing opener as exit 1", async () => {
    const t = fakeDeps({});
    t.deps.opener.open = async () => {
      throw new Error("gh timed out");
    };
    expect(await runRelease({ open: true }, t.deps)).toBe(1);
    expect(t.err[0]).toContain("gh timed out");
  });

  it("--tag prints the name and commands, opens nothing", async () => {
    const t = fakeDeps({ tags: ["v2026.12.08"], branches: [] });
    expect(await runRelease({ tag: true }, t.deps)).toBe(0);
    const text = t.out.join("\n");
    expect(text).toContain("Tag: v2026.12.08-2");
    expect(text).toContain("git push origin v2026.12.08-2");
    expect(t.opened).toEqual([]);
  });

  it("refuses --tag with --open", async () => {
    const t = fakeDeps({});
    expect(await runRelease({ tag: true, open: true }, t.deps)).toBe(1);
  });
});
