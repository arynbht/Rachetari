import { describe, expect, it } from "vitest";

import { cleanupMerged, discardCardWork } from "../loop/cleanup.js";
import {
  claudeJson,
  fakeGit,
  fakeLinkFs,
  fakePipelineDeps,
  fakeProc,
  ok,
} from "./fakes.js";
import { linkDependencies, linkNote, unlinkDependencies } from "./link-deps.js";
import { runCard } from "./run-card.js";
import type { ProcessSpec, RunEvent } from "./types.js";
import { worktreePath } from "./worktree.js";

const repo = "/r/app";
const wt = worktreePath(repo, "c1").split("\\").join("/");

describe("linkDependencies", () => {
  it("links the main node_modules into the worktree: junction on Windows", async () => {
    const fs = fakeLinkFs({ dirs: [`${repo}/node_modules`] });
    const r = await linkDependencies(fs, repo, wt, "win32");
    expect(r).toEqual({ status: "linked" });
    expect(fs.symlinks).toEqual([
      {
        target: `${repo}/node_modules`,
        path: `${wt}/node_modules`,
        type: "junction",
      },
    ]);
  });
  it("uses a plain dir symlink elsewhere", async () => {
    const fs = fakeLinkFs({ dirs: [`${repo}/node_modules`] });
    await linkDependencies(fs, repo, wt, "linux");
    expect(fs.symlinks[0]?.type).toBe("dir");
  });
  it("does nothing when the main checkout has no node_modules", async () => {
    const fs = fakeLinkFs();
    const r = await linkDependencies(fs, repo, wt, "linux");
    expect(r.status).toBe("none");
    expect(fs.symlinks).toEqual([]);
  });
  it("says so only when the project has a package.json", async () => {
    const plain = await linkDependencies(fakeLinkFs(), repo, wt, "linux");
    expect(linkNote(plain)).toBeUndefined();
    const fs = fakeLinkFs({ dirs: [`${repo}/package.json`] });
    const missing = await linkDependencies(fs, repo, wt, "linux");
    expect(linkNote(missing)).toMatch(/not linked: .*does not exist/);
  });
  it("does nothing when the worktree already has one", async () => {
    const fs = fakeLinkFs({
      dirs: [`${repo}/node_modules`, `${wt}/node_modules`],
    });
    expect((await linkDependencies(fs, repo, wt, "linux")).status).toBe("none");
    expect(fs.symlinks).toEqual([]);
  });
  it("reports a failure instead of throwing", async () => {
    const fs = fakeLinkFs({
      dirs: [`${repo}/node_modules`],
      failSymlink: "EPERM",
    });
    expect(await linkDependencies(fs, repo, wt, "linux")).toEqual({
      status: "failed",
      detail: "EPERM",
    });
  });
  it("says so when the fs has no link support", async () => {
    const r = await linkDependencies({}, repo, wt, "linux");
    expect(r.status).toBe("unsupported");
  });
});

describe("unlinkDependencies", () => {
  it("removes only a link, never a real folder", async () => {
    const real = fakeLinkFs({ dirs: [`${wt}/node_modules`] });
    expect(await unlinkDependencies(real, wt)).toBe(false);
    expect(real.unlinked).toEqual([]);

    const linked = fakeLinkFs({ dirs: [`${repo}/node_modules`] });
    await linkDependencies(linked, repo, wt, "linux");
    expect(await unlinkDependencies(linked, wt)).toBe(true);
    expect(linked.unlinked).toEqual([`${wt}/node_modules`]);
  });
  it("is a no-op without fs support", async () => {
    expect(await unlinkDependencies(undefined, wt)).toBe(false);
    expect(await unlinkDependencies({}, wt)).toBe(false);
  });
});

describe("worktree removal never follows the link", () => {
  const has = (a: string[], ...w: string[]) => w.every((x) => a.includes(x));
  it("cleanupMerged unlinks before `git worktree remove`", async () => {
    const fs = fakeLinkFs({ dirs: [`${repo}/node_modules`] });
    await linkDependencies(fs, repo, wt, "linux");
    const order: string[] = [];
    const orig = fs.unlink;
    fs.unlink = (p) => {
      order.push("unlink");
      return orig(p);
    };
    const { git } = fakeGit([
      [
        (a) => has(a, "worktree", "list"),
        { stdout: `worktree ${wt}\nHEAD x\n` },
      ],
      [(a) => has(a, "rev-parse"), { stdout: "tip1\n" }],
      [(a) => has(a, "rev-list"), { stdout: "0\n" }],
      [
        (a) => has(a, "worktree", "remove"),
        (n) => {
          order.push(`remove@${n}`);
          return {};
        },
      ],
    ]);
    const r = await cleanupMerged(
      git,
      { repoPath: repo, cardId: "c1", base: "develop" },
      fs,
    );
    expect(r.status).toBe("cleaned");
    expect(order[0]).toBe("unlink");
    expect(order[1]).toMatch(/^remove@/);
    expect(fs.unlinked).toEqual([`${wt}/node_modules`]);
  });
  it("discardCardWork unlinks before the forced remove", async () => {
    const fs = fakeLinkFs({ dirs: [`${repo}/node_modules`] });
    await linkDependencies(fs, repo, wt, "linux");
    let linkedAtRemove: boolean | undefined;
    const { git } = fakeGit([
      [(a) => has(a, "worktree", "list"), { stdout: `worktree ${wt}\n` }],
      [
        (a) => has(a, "worktree", "remove", "--force"),
        () => {
          void fs
            .isLink(`${wt}/node_modules`)
            .then((v) => (linkedAtRemove = v));
          return {};
        },
      ],
    ]);
    await discardCardWork(git, repo, "c1", fs);
    await Promise.resolve();
    expect(fs.unlinked).toEqual([`${wt}/node_modules`]);
    expect(linkedAtRemove).toBe(false);
  });
  it("discardCardWork drops our link from a folder git has forgotten (trial F47)", async () => {
    const fs = fakeLinkFs({ dirs: [`${repo}/node_modules`] });
    await linkDependencies(fs, repo, wt, "linux");
    const { git, calls } = fakeGit([
      [(a) => has(a, "worktree", "list"), { stdout: `worktree ${repo}\n` }],
    ]);
    await discardCardWork(git, repo, "c1", fs);
    expect(fs.unlinked).toEqual([`${wt}/node_modules`]);
    expect(calls.some((c) => has(c.args, "worktree", "remove"))).toBe(false);
  });
});

describe("runCard links dependencies", () => {
  const approve = JSON.stringify({ approved: true, findings: [] });
  const reviewer = (s: ProcessSpec) =>
    s.input?.includes("Commit to review") === true;
  function go(fs: ReturnType<typeof fakeLinkFs>) {
    const events: RunEvent[] = [];
    const { git, calls } = fakeGit([
      [(a) => a[0] === "diff", ok("M\tsrc/a.ts")],
      [(a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref", ok("develop\n")],
      [(a) => a[0] === "rev-parse", ok("sha1\n")],
    ]);
    const { proc } = fakeProc((s) =>
      s.bin === "claude"
        ? { stdout: claudeJson({ result: reviewer(s) ? approve : "built" }) }
        : {},
    );
    const deps = fakePipelineDeps(git, proc, {
      fs,
      emit: (e) => events.push(e),
    });
    const p = runCard(deps, {
      repoPath: repo,
      cardId: "c1",
      cardPath: "CARD.md",
      filesInScope: ["src/"],
      gate: "low",
      platform: "linux",
      config: { riskPaths: {} },
    });
    return { p, events, calls };
  }
  it("links right after the worktree is created and never installs", async () => {
    const fs = fakeLinkFs({ dirs: [`${repo}/node_modules`] });
    const { p, events, calls } = go(fs);
    await p;
    expect(fs.symlinks).toHaveLength(1);
    expect(
      events.some((e) => e.type === "note" && /linked/.test(e.detail)),
    ).toBe(false);
    expect(calls.some((c) => /install|\bci\b/.test(c.args.join(" ")))).toBe(
      false,
    );
  });
  it("emits a note and carries on when the link fails", async () => {
    const fs = fakeLinkFs({
      dirs: [`${repo}/node_modules`],
      failSymlink: "EPERM",
    });
    const { p, events } = go(fs);
    const r = await p;
    expect(r.outcome.kind).toBe("merged");
    expect(events).toContainEqual({
      type: "note",
      cardId: "c1",
      detail: "dependencies not linked: EPERM",
    });
  });
});

describe("workspace packages' node_modules (fit change 2)", () => {
  const workspace = (extra: string[] = []) =>
    fakeLinkFs({
      dirs: [
        `${repo}/node_modules`,
        `${repo}/packages/api/node_modules`,
        `${repo}/packages/web/node_modules`,
        `${repo}/apps/site/node_modules`,
        `${repo}/tools/node_modules`,
        `${repo}/packages/docs`,
        `${repo}/.cache/x/node_modules`,
        `${wt}/packages/api`,
        `${wt}/packages/docs`,
        `${wt}/apps/site`,
        `${wt}/tools`,
        ...extra,
      ],
    });

  it("links each package folder's node_modules to the same place, when the worktree has the folder", async () => {
    const fs = workspace();
    const r = await linkDependencies(fs, repo, wt, "linux");
    expect(r).toEqual({
      status: "linked",
      packages: ["apps/site", "packages/api", "tools"],
    });
    expect(fs.symlinks).toEqual(
      ["", "apps/site/", "packages/api/", "tools/"].map((rel) => ({
        target: `${repo}/${rel}node_modules`,
        path: `${wt}/${rel}node_modules`,
        type: "dir",
      })),
    );
  });

  it("leaves a package folder the worktree already has node_modules in", async () => {
    const fs = workspace([`${wt}/packages/api/node_modules`]);
    const r = await linkDependencies(fs, repo, wt, "win32");
    expect(r).toMatchObject({ packages: ["apps/site", "tools"] });
    expect(fs.symlinks.every((s) => s.type === "junction")).toBe(true);
  });

  it("links the packages even when the root has none, and keeps going past one failure", async () => {
    const fs = fakeLinkFs({
      dirs: [
        `${repo}/packages/api/node_modules`,
        `${repo}/packages/web/node_modules`,
        `${wt}/packages/api`,
        `${wt}/packages/web`,
      ],
      failSymlink: (p) => (p.includes("/api/") ? "EPERM" : undefined),
    });
    const r = await linkDependencies(fs, repo, wt, "linux");
    expect(r).toEqual({
      status: "linked",
      packages: ["packages/web"],
      detail: "packages/api: EPERM",
    });
  });

  it("unlinks every package link it made, and never a real folder", async () => {
    const fs = workspace([`${wt}/packages/docs/node_modules`]);
    await linkDependencies(fs, repo, wt, "linux");
    expect(await unlinkDependencies(fs, wt)).toBe(true);
    expect([...fs.unlinked].sort()).toEqual(
      [
        `${wt}/node_modules`,
        `${wt}/apps/site/node_modules`,
        `${wt}/packages/api/node_modules`,
        `${wt}/tools/node_modules`,
      ].sort(),
    );
  });

  it("cleanupMerged and discardCardWork drop the package links before removing the worktree", async () => {
    const has = (a: string[], ...w: string[]) => w.every((x) => a.includes(x));
    for (const which of ["cleanup", "discard"] as const) {
      const fs = workspace();
      await linkDependencies(fs, repo, wt, "linux");
      let linksAtRemove = -1;
      const { git } = fakeGit([
        [
          (a) => has(a, "worktree", "list"),
          { stdout: `worktree ${wt}\nHEAD x\n` },
        ],
        [(a) => has(a, "rev-parse"), { stdout: "tip1\n" }],
        [(a) => has(a, "rev-list"), { stdout: "0\n" }],
        [
          (a) => has(a, "worktree", "remove"),
          () => {
            linksAtRemove = 4 - fs.unlinked.length;
            return {};
          },
        ],
      ]);
      if (which === "cleanup")
        await cleanupMerged(
          git,
          { repoPath: repo, cardId: "c1", base: "develop" },
          fs,
        );
      else await discardCardWork(git, repo, "c1", fs);
      expect(linksAtRemove).toBe(0);
    }
  });

  it("runCard excludes nested links from git when it linked packages", async () => {
    const fs = workspace();
    const appended: string[] = [];
    fs.appendText = (_p, t) => Promise.resolve(void appended.push(t));
    const { git } = fakeGit([
      [(a) => a[0] === "diff", ok("M\tsrc/a.ts")],
      [(a) => a[0] === "rev-parse" && a[1] === "--abbrev-ref", ok("develop\n")],
      [
        (a) => a[0] === "rev-parse" && a[1] === "--git-path",
        ok("info/exclude\n"),
      ],
      [(a) => a[0] === "rev-parse", ok("sha1\n")],
    ]);
    const { proc } = fakeProc((s) =>
      s.bin === "claude"
        ? {
            stdout: claudeJson({
              result: s.input?.includes("Commit to review")
                ? JSON.stringify({ approved: true, findings: [] })
                : "built",
            }),
          }
        : {},
    );
    await runCard(fakePipelineDeps(git, proc, { fs }), {
      repoPath: repo,
      cardId: "c1",
      cardPath: "CARD.md",
      filesInScope: ["src/"],
      gate: "low",
      platform: "linux",
      config: { riskPaths: {} },
    });
    expect(appended.join("")).toMatch(/^\n?\/node_modules\nnode_modules\n$/);
  });
});
