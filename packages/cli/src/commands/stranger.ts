import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseEnv } from "node:util";

import { repoDir } from "../repo-dir.js";
import { Refusal } from "./refusal.js";
import { startApp } from "./stranger/app.js";
import { createClient } from "./stranger/client.js";
import { fillIn, parseConfig, type StrangerConfig } from "./stranger/config.js";
import {
  type HostRules,
  hostRules,
  liveDatabase,
  mayTouch,
  needsOwnership,
} from "./stranger/hosts.js";
import { exampleConfig } from "./stranger/init.js";
import { type Browser, startBrowser } from "./stranger/keyboard/browser.js";
import { CantTry } from "./stranger/outcome.js";
import { consoleText, markdown, type Report } from "./stranger/report.js";
import { runChecks } from "./stranger/run.js";

export interface StrangerFlags {
  init?: boolean;
  url?: string;
  iOwnThis?: string[];
  allowWrites?: boolean;
  json?: boolean;
}

export interface StrangerEnv {
  env: NodeJS.ProcessEnv;
  now(): Date;
  out(text: string): void;
  err(text: string): void;
}

const FILE = "stranger.json";
const COULD_NOT_RUN = 2;

const refuse = (message: string): never => {
  throw new Refusal(message, COULD_NOT_RUN);
};

/** The shell's variables first, then the names the project keeps in its .env files. */
function withProjectEnv(
  dir: string,
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const files = [
    ".env",
    ".env.development",
    ".env.local",
    ".env.development.local",
  ]
    .map((name) => join(dir, name))
    .filter((path) => existsSync(path))
    .map((path) => parseEnv(readFileSync(path, "utf8")));
  return Object.assign({}, ...files, env) as NodeJS.ProcessEnv;
}

function readConfig(dir: string, url: string | undefined): StrangerConfig {
  const path = join(dir, FILE);
  if (!existsSync(path))
    return url
      ? {}
      : refuse(
          `there is no ${FILE} here. Write one with "rachetari stranger --init", or give an address with --url.`,
        );
  const { config, problems } = parseConfig(readFileSync(path, "utf8"));
  if (problems.length > 0)
    refuse(
      `${FILE} needs fixing:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    );
  return config;
}

function baseUrl(
  config: StrangerConfig,
  flag: string | undefined,
  rules: HostRules,
): URL {
  const text = flag ?? config.url ?? refuse(`${FILE} has no "url".`);
  const url = URL.canParse(text) ? new URL(text) : undefined;
  if (!url || !/^https?:$/.test(url.protocol))
    return refuse(
      `"${text}" is not a web address, such as http://localhost:3000.`,
    );
  if (!mayTouch(rules, url))
    refuse(`${needsOwnership(url.host)}. Only ever test what you own.`);
  return url;
}

/** Two sign-ins that turn out to be one account would make everything look open. */
function refuseSameAccount(
  config: StrangerConfig,
  env: NodeJS.ProcessEnv,
): void {
  const { a, b } = config.accounts ?? {};
  if (!a || !b) return;
  try {
    if (
      JSON.stringify(fillIn(a, env, "")) === JSON.stringify(fillIn(b, env, ""))
    )
      refuse(
        "accounts a and b are the same account. It takes two different ones.",
      );
  } catch (e) {
    // A variable that isn't set: the checks that need the account say so.
    if (!(e instanceof CantTry)) throw e;
  }
}

async function writeExample(
  dir: string,
  flags: StrangerFlags,
  io: StrangerEnv,
) {
  const path = join(dir, FILE);
  if (existsSync(path))
    refuse(`${FILE} is already there; delete it first to write a new one.`);
  await writeFile(path, exampleConfig(dir, flags.url), "utf8");
  io.out(
    `wrote ${FILE}. Fill in every <...> in it, set the variables it names, then run "rachetari stranger".\n`,
  );
  return 0;
}

/** One browser for the whole run, started when the first check needs it. */
function lazyBrowser(env: NodeJS.ProcessEnv, rules: HostRules) {
  let started: Promise<Browser> | undefined;
  return {
    get: () =>
      (started ??= startBrowser(env, {
        mayOpen: (url) => mayTouch(rules, url),
      })),
    close: async () => {
      const browser = await started?.catch(() => undefined);
      await browser?.close();
    },
  };
}

async function test(
  dir: string,
  flags: StrangerFlags,
  io: StrangerEnv,
): Promise<number> {
  const config = readConfig(dir, flags.url);
  const env = withProjectEnv(dir, io.env);
  const rules = hostRules(
    flags.iOwnThis ?? [],
    !!flags.allowWrites,
    liveDatabase(env),
  );
  const base = baseUrl(config, flags.url, rules);
  refuseSameAccount(config, env);
  const client = createClient(rules);
  const browser = lazyBrowser(io.env, rules);
  const app = await startApp(dir, config.start, base);
  try {
    const findings = await runChecks(
      dir,
      { base, env, config, client, browser: browser.get },
      (title) => io.err(`· ${title}\n`),
    );
    const report: Report = {
      url: base.href,
      at: io.now().toISOString(),
      requests: client.sent(),
      findings,
    };
    await writeReport(dir, report);
    io.out(
      flags.json
        ? `${JSON.stringify(report, null, 2)}\n`
        : consoleText(report, ".rachetari/stranger-report.md"),
    );
    return findings.some((f) => f.result === "broke in") ? 1 : 0;
  } finally {
    await browser.close();
    app.stop();
  }
}

async function writeReport(dir: string, report: Report): Promise<void> {
  const at = join(dir, ".rachetari");
  await mkdir(at, { recursive: true });
  await writeFile(join(at, "stranger-report.md"), markdown(report), "utf8");
  await writeFile(
    join(at, "stranger-report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );
}

/**
 * `rachetari stranger [path]`: tries on the running app what an outsider would, and walks
 * its pages by keyboard. Exit: 0 nothing got in, 1 something did, 2 it could not run.
 */
export async function runStranger(
  path: string,
  flags: StrangerFlags,
  io: StrangerEnv,
): Promise<number> {
  const dir = repoDir(path);
  try {
    return await (flags.init ? writeExample : test)(dir, flags, io);
  } catch (e) {
    io.err(`rachetari stranger: ${(e as Error).message}\n`);
    return COULD_NOT_RUN;
  }
}
