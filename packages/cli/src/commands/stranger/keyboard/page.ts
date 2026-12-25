import { setTimeout as wait } from "node:timers/promises";

import { CantTry } from "../outcome.js";
import type { Cookie } from "../session.js";
import type { DevTools } from "./devtools.js";
import { PAGE_SCRIPT } from "./page-script.js";

export interface PageRules {
  /** May the browser open this address as a page? */
  mayOpen(url: URL): boolean;
}

const LOAD_MS = 20_000;
const QUIET_MS = 400;

interface KeyInfo {
  code: string;
  keyCode: number;
  text?: string;
}

const KEYS: Record<string, KeyInfo> = {
  Tab: { code: "Tab", keyCode: 9 },
  Enter: { code: "Enter", keyCode: 13, text: "\r" },
  Space: { code: "Space", keyCode: 32, text: " " },
  Escape: { code: "Escape", keyCode: 27 },
  ArrowUp: { code: "ArrowUp", keyCode: 38 },
  ArrowDown: { code: "ArrowDown", keyCode: 40 },
  ArrowLeft: { code: "ArrowLeft", keyCode: 37 },
  ArrowRight: { code: "ArrowRight", keyCode: 39 },
};

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Page {
  goto(url: URL): Promise<void>;
  url(): Promise<URL>;
  /** The status the page itself was answered with. */
  status(): Promise<number>;
  /** Runs JavaScript in the page and returns its (awaited) value. */
  run<T>(script: string): Promise<T>;
  press(key: string): Promise<void>;
  type(text: string): Promise<void>;
  /** From now on nothing the page does can change data or leave the page. */
  lock(): void;
  /** How many requests the lock has stopped. */
  stopped(): number;
  picture(box: Box): Promise<string>;
  cookies(): Promise<Array<Cookie & { domain: string }>>;
  setCookies(url: URL, cookies: readonly Cookie[]): Promise<void>;
  /** The last sign-in token the page itself sent, by host. */
  tokenSentTo(host: string): string | undefined;
  close(): Promise<void>;
}

interface Paused {
  requestId: string;
  frameId: string;
  resourceType: string;
  request: { url: string; method: string };
}

const isReading = (method: string): boolean =>
  ["GET", "HEAD", "OPTIONS"].includes(method);

type Send = (
  method: string,
  params?: object,
) => Promise<Record<string, unknown>>;

/** Follows what the page asks for, and refuses what it may not have. */
function watchRequests(
  tools: DevTools,
  session: string,
  mainFrame: string,
  send: Send,
  rules: PageRules,
) {
  const state = {
    locked: false,
    stopped: 0,
    loaded: () => {},
    tokens: new Map<string, string>(),
  };
  const quietly = (method: string, params: object) =>
    void send(method, params).catch(() => undefined);

  tools.on(session, "Fetch.requestPaused", (params) => {
    const { requestId, frameId, resourceType, request } =
      params as unknown as Paused;
    // An embedded page (a payment form, a map) loads as it would for anyone.
    const isPage = resourceType === "Document" && frameId === mainFrame;
    const refused =
      (isPage && !rules.mayOpen(new URL(request.url))) ||
      (state.locked && (isPage || !isReading(request.method)));
    if (refused) state.stopped += 1;
    quietly(
      refused ? "Fetch.failRequest" : "Fetch.continueRequest",
      refused ? { requestId, errorReason: "BlockedByClient" } : { requestId },
    );
  });
  tools.on(session, "Network.requestWillBeSent", (params) => {
    const { url, headers } = params["request"] as {
      url: string;
      headers: Record<string, string>;
    };
    const token = /^Bearer (.+)$/i.exec(
      headers["Authorization"] ?? headers["authorization"] ?? "",
    )?.[1];
    if (token) state.tokens.set(new URL(url).host, token);
  });
  tools.on(session, "Page.loadEventFired", () => state.loaded());
  // An open alert stops the whole page: answer "Cancel" for the visitor.
  tools.on(session, "Page.javascriptDialogOpening", (params) =>
    quietly("Page.handleJavaScriptDialog", {
      accept: params["type"] === "beforeunload",
    }),
  );
  return state;
}

async function evaluate<T>(send: Send, script: string): Promise<T> {
  const r = await send("Runtime.evaluate", {
    expression: script,
    awaitPromise: true,
    returnByValue: true,
  });
  const failed = r["exceptionDetails"] as
    { exception?: { description?: string }; text: string } | undefined;
  if (failed) throw new Error(failed.exception?.description ?? failed.text);
  return (r["result"] as { value: T }).value;
}

async function pressKey(send: Send, key: string): Promise<void> {
  const info = KEYS[key];
  if (!info)
    throw new CantTry(
      `there is no key "${key}"; use one of ${Object.keys(KEYS).join(", ")}.`,
    );
  const event = {
    key: key === "Space" ? " " : key,
    code: info.code,
    windowsVirtualKeyCode: info.keyCode,
  };
  await send("Input.dispatchKeyEvent", {
    type: info.text ? "keyDown" : "rawKeyDown",
    ...event,
    ...(info.text ? { text: info.text } : {}),
  });
  await send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

async function setUp(send: Send): Promise<void> {
  await send("Page.enable");
  await send("Network.enable");
  // Its requests would go round the lock.
  await send("Network.setBypassServiceWorker", { bypass: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SCRIPT });
}

export async function openPage(
  tools: DevTools,
  browserContextId: string,
  rules: PageRules,
): Promise<Page> {
  const { targetId } = await tools.send("Target.createTarget", {
    url: "about:blank",
    browserContextId,
  });
  const { sessionId } = await tools.send("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const session = sessionId as string;
  const send: Send = (method, params) =>
    tools.send(method, { ...params }, session);
  const state = watchRequests(tools, session, targetId as string, send, rules);
  await setUp(send);
  const run = <T>(script: string) => evaluate<T>(send, script);

  return {
    run,
    lock: () => {
      state.locked = true;
    },
    stopped: () => state.stopped,
    url: async () => new URL(await run<string>("location.href")),
    status: () =>
      run<number>(
        'performance.getEntriesByType("navigation")[0]?.responseStatus ?? 0',
      ),
    goto: async (url) => {
      if (!rules.mayOpen(url)) throw new CantTry(`${url.host} is not yours.`);
      state.locked = false;
      const load = new Promise<void>((done) => {
        state.loaded = done;
      });
      const { errorText } = await send("Page.navigate", { url: url.href });
      if (errorText)
        throw new CantTry(
          `the browser could not open ${url.pathname} (${errorText as string}).`,
        );
      await Promise.race([load, wait(LOAD_MS, undefined, { ref: false })]);
      await wait(QUIET_MS);
    },
    press: (key) => pressKey(send, key),
    type: async (text) => void (await send("Input.insertText", { text })),
    picture: async (box) => {
      const shot = await send("Page.captureScreenshot", {
        clip: { ...box, scale: 1 },
        captureBeyondViewport: true,
      });
      return shot["data"] as string;
    },
    cookies: async () => {
      const r = await tools.send("Storage.getCookies", { browserContextId });
      return r["cookies"] as Array<Cookie & { domain: string }>;
    },
    setCookies: async (url, cookies) => {
      if (cookies.length === 0) return;
      await tools.send("Storage.setCookies", {
        browserContextId,
        cookies: cookies.map(({ name, value, httpOnly }) => ({
          name,
          value,
          httpOnly,
          url: url.origin,
        })),
      });
    },
    tokenSentTo: (host) => state.tokens.get(host),
    close: async () => {
      await tools.send("Target.closeTarget", { targetId });
    },
  };
}
