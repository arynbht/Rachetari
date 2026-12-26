import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const NO_BROWSER =
  'no Chrome, Edge or Chromium was found. Install Chrome, or run "npx playwright install chromium", or put the path of one in CHROME_PATH.';

const INSIDE_PLAYWRIGHT = [
  "chrome-linux64/chrome",
  "chrome-linux/chrome",
  "chrome-win64/chrome.exe",
  "chrome-win/chrome.exe",
  "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
];

function playwrightFolder(env: NodeJS.ProcessEnv, platform: string): string {
  if (env["PLAYWRIGHT_BROWSERS_PATH"]) return env["PLAYWRIGHT_BROWSERS_PATH"];
  if (platform === "win32")
    return join(env["LOCALAPPDATA"] ?? homedir(), "ms-playwright");
  return platform === "darwin"
    ? join(homedir(), "Library", "Caches", "ms-playwright")
    : join(homedir(), ".cache", "ms-playwright");
}

/** Browsers the project's Playwright downloaded, newest first. */
function fromPlaywright(folder: string): string[] {
  if (!existsSync(folder)) return [];
  const build = (name: string) => Number(name.split("-")[1]);
  return readdirSync(folder)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => build(b) - build(a))
    .flatMap((name) => INSIDE_PLAYWRIGHT.map((p) => join(folder, name, p)));
}

function installed(env: NodeJS.ProcessEnv, platform: string): string[] {
  if (platform === "win32")
    return [
      env["PROGRAMFILES"],
      env["PROGRAMFILES(X86)"],
      env["LOCALAPPDATA"],
    ].flatMap((dir) =>
      dir
        ? [
            join(dir, "Google/Chrome/Application/chrome.exe"),
            join(dir, "Microsoft/Edge/Application/msedge.exe"),
          ]
        : [],
    );
  if (platform === "darwin")
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
  return [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ];
}

/** A browser already on this machine. Nothing is ever downloaded. */
export function findBrowser(
  env: NodeJS.ProcessEnv,
  platform: string = process.platform,
): string | undefined {
  return [
    env["CHROME_PATH"],
    env["PUPPETEER_EXECUTABLE_PATH"],
    ...fromPlaywright(playwrightFolder(env, platform)),
    ...installed(env, platform),
  ].find((p): p is string => !!p && existsSync(p));
}
