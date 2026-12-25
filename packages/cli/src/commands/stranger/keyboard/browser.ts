import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";

import { CantTry } from "../outcome.js";
import type { Who } from "../who.js";
import { DevTools } from "./devtools.js";
import { findBrowser, NO_BROWSER } from "./find-browser.js";
import { openPage, type Page, type PageRules } from "./page.js";

export interface Browser {
  /** A new page, as a visitor or in the browser of a test account. */
  page(as?: Who): Promise<Page>;
  close(): Promise<void>;
}

const FLAGS = [
  "--headless=new",
  "--remote-debugging-pipe",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-extensions",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-default-apps",
  "--disable-features=OptimizationHints,OptimizationGuideModelDownloading,Translate,MediaRouter",
  "--disable-sync",
  "--mute-audio",
];

/** Chrome refuses its sandbox to root, which is who runs in most containers. */
const asRoot = (): string[] =>
  process.getuid?.() === 0 ? ["--no-sandbox"] : [];

export async function startBrowser(
  env: NodeJS.ProcessEnv,
  rules: PageRules,
): Promise<Browser> {
  const path = findBrowser(env);
  if (!path) throw new CantTry(NO_BROWSER);
  const profile = await mkdtemp(join(tmpdir(), "rachetari-stranger-"));
  const child = spawn(
    path,
    [...FLAGS, ...asRoot(), `--user-data-dir=${profile}`, "about:blank"],
    {
      stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  const ended = new Promise<void>((done) => {
    child.once("close", () => done());
    child.once("error", () => done());
  });
  const tools = new DevTools(
    child.stdio[3] as Writable,
    child.stdio[4] as Readable,
  );
  const close = async () => {
    await tools.send("Browser.close").catch(() => child.kill());
    await ended;
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    await tools.send("Browser.getVersion");
  } catch (e) {
    await close();
    throw new CantTry(
      `the browser at ${path} did not start (${(e as Error).message}).`,
    );
  }
  const contexts = new Map<string, Promise<string>>();
  const contextOf = (as: string): Promise<string> => {
    const known =
      contexts.get(as) ??
      tools
        .send("Target.createBrowserContext")
        .then((r) => r["browserContextId"] as string);
    contexts.set(as, known);
    return known;
  };
  return {
    page: async (as) =>
      openPage(tools, await contextOf(as ?? "visitor"), rules),
    close,
  };
}
