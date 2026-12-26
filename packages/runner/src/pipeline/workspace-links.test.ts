// A card worktree of a workspace, on a real disk: what each package's imports lead to.
import { execFileSync } from "node:child_process";
import {
  access,
  appendFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { linkDependencies, unlinkDependencies } from "./link-deps.js";
import { entryFolders, type LinkFs } from "./workspace-links.js";

const yes = () => true;
const no = () => false;
const fs: LinkFs = {
  exists: (p) => access(p).then(yes, no),
  symlink: (t, p, type) => symlink(t, p, type),
  isLink: (p) => lstat(p).then((s) => s.isSymbolicLink(), no),
  unlink: (p) => unlink(p),
  appendText: async (p, t) => {
    await mkdir(dirname(p), { recursive: true });
    await appendFile(p, t);
  },
  listDir: (p) => readdir(p),
  readText: (p) => readFile(p, "utf8"),
  realPath: (p) => realpath(p),
  makeDir: async (p) => {
    await mkdir(p, { recursive: true });
  },
  copyDir: (a, b) => cp(a, b, { recursive: true }),
  removeDir: (p) => rm(p, { recursive: true, force: true }),
};
const LINK = process.platform === "win32" ? "junction" : "dir";

let root: string;
let repo: string;
let wt: string;

async function put(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}
async function link(target: string, path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await symlink(target, path, LINK);
}
const pkg = (name: string, main: string) =>
  JSON.stringify({ name, main, type: "commonjs" });

/** Two packages where `web` uses `api`, and one outside package, as pnpm lays them out. */
async function sources(at: string, api: string): Promise<void> {
  await put(join(at, "packages/api/package.json"), pkg("@me/api", api));
  await put(join(at, "packages/api/index.js"), 'module.exports = "main";');
  await put(join(at, "packages/web/package.json"), pkg("@me/web", "index.js"));
  await put(
    join(at, "packages/web/index.js"),
    'console.log(require("@me/api"), require("left"));',
  );
}
const runWeb = (at: string) =>
  execFileSync(process.execPath, [join(at, "packages/web/index.js")], {
    encoding: "utf8",
  }).trim();

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "rachetari-ws-")));
  repo = join(root, "app");
  wt = join(root, "wt");
  const store = join(repo, "node_modules/.pnpm/left/node_modules/left");
  await put(join(store, "index.js"), 'module.exports = "left";');
  await link(store, join(repo, "packages/web/node_modules/left"));
  await mkdir(join(repo, "packages/api"), { recursive: true });
  await link(
    join(repo, "packages/api"),
    join(repo, "packages/web/node_modules/@me/api"),
  );
});
afterEach(() => rm(root, { recursive: true, force: true }));

const linkAll = () => linkDependencies(fs, repo, wt, process.platform);

describe("a workspace's own packages in a card worktree", () => {
  it("lead to the card's copy, and everything else to the main checkout", async () => {
    await sources(repo, "index.js");
    await sources(wt, "index.js");
    await writeFile(
      join(wt, "packages/api/index.js"),
      'module.exports = "card";',
    );
    expect(await linkAll()).toEqual({
      status: "linked",
      packages: ["packages/web"],
    });
    expect(runWeb(wt)).toBe("card left");
    expect(runWeb(repo)).toBe("main left");
  });

  it("bring their built files along, so nothing breaks before the card builds them", async () => {
    await sources(repo, "./dist/index.js");
    await sources(wt, "./dist/index.js");
    const built = "packages/api/dist/index.js";
    await put(join(repo, built), 'module.exports = "built";');
    await linkAll();
    expect(runWeb(wt)).toBe("built left");
    await writeFile(join(wt, built), 'module.exports = "built again";');
    expect(runWeb(wt)).toBe("built again left");
    expect(runWeb(repo)).toBe("built left");
  });

  it("stay the main checkout's when the card's branch has no such package", async () => {
    await sources(repo, "index.js");
    await sources(wt, "index.js");
    await rm(join(wt, "packages/api"), { recursive: true });
    await linkAll();
    expect(runWeb(wt)).toBe("main left");
  });

  it("are unlinked without touching what they lead to", async () => {
    await sources(repo, "index.js");
    await sources(wt, "index.js");
    await linkAll();
    expect(await unlinkDependencies(fs, wt)).toBe(true);
    expect(await fs.exists(join(wt, "packages/web/node_modules"))).toBe(false);
    expect(await fs.exists(join(wt, "packages/api/index.js"))).toBe(true);
    expect(runWeb(repo)).toBe("main left");
  });

  it("leaves a folder it did not make alone", async () => {
    await sources(wt, "index.js");
    const own = join(wt, "packages/web/node_modules/mine");
    await link(join(wt, "packages/api"), own);
    expect(await unlinkDependencies(fs, wt)).toBe(false);
    expect(await fs.exists(own)).toBe(true);
  });
});

describe("npm and yarn, which put every package in one root folder", () => {
  it("lead to the card's copy too", async () => {
    await sources(repo, "index.js");
    await sources(wt, "index.js");
    await rm(join(repo, "packages/web/node_modules"), { recursive: true });
    await put(join(repo, "node_modules/left/index.js"), 'module.exports = "l"');
    await link(join(repo, "packages/api"), join(repo, "node_modules/@me/api"));
    await writeFile(join(wt, "packages/api/index.js"), "module.exports = 'c'");
    expect(await linkAll()).toEqual({ status: "linked" });
    expect(runWeb(wt)).toBe("c l");
    expect(await unlinkDependencies(fs, wt)).toBe(true);
    expect(runWeb(repo)).toBe("main l");
  });
});

describe("entryFolders", () => {
  it("reads the top folders of every way a package is imported", () => {
    const json = JSON.stringify({
      main: "./dist/index.js",
      types: "types/index.d.ts",
      exports: { ".": { import: "./esm/a.js" }, "./x": "./x.js" },
      bin: { a: "dist/bin.js" },
    });
    expect(entryFolders(json).sort()).toEqual(["dist", "esm", "types"]);
    expect(entryFolders("not json")).toEqual([]);
    expect(entryFolders('{"main":"../out/a.js"}')).toEqual([]);
  });
});
