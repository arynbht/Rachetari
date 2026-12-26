import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PRACTICE_ENV, startPracticeApp } from "../practice-app.js";
import { findAxe, runAxe } from "./axe.js";
import { type Browser, startBrowser } from "./browser.js";
import { findBrowser } from "./find-browser.js";
import { signInOnPage } from "./sign-in.js";
import { type Walk, walkPage } from "./walk.js";

const found = findBrowser(process.env);
const DESKTOP = fileURLToPath(
  new URL("../../../../../../apps/desktop", import.meta.url),
);

describe.skipIf(!found)(
  `the keyboard walk in a real browser${found ? "" : " (skipped: no browser on this machine)"}`,
  () => {
    let browser: Browser;
    let server: Server;
    let html = "";
    const posted: string[] = [];
    let base: URL;

    beforeAll(async () => {
      server = createServer((req, res) => {
        if (req.method !== "GET") posted.push(`${req.method} ${req.url}`);
        res.setHeader("content-type", "text/html");
        res.end(`<!doctype html><title>t</title>${html}`);
      });
      await new Promise<void>((done) =>
        server.listen(0, "127.0.0.1", () => done()),
      );
      base = new URL(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      );
      browser = await startBrowser(process.env, {
        mayOpen: (url) => url.hostname === "127.0.0.1",
      });
    });
    afterAll(async () => {
      await browser?.close();
      server?.close();
      server?.closeAllConnections();
    });

    async function walk(body: string): Promise<Walk> {
      html = body;
      const page = await browser.page();
      try {
        await page.goto(base);
        return await walkPage(page);
      } finally {
        await page.close();
      }
    }
    const labels = (controls: Walk["controls"]) => controls.map((c) => c.label);

    it("finds what only a mouse can click, however the click is attached", async () => {
      const { unreachable } = await walk(`
        <button>Real</button>
        <div onclick="1">Inline</div>
        <div id="added">Added</div>
        <div id="react">React</div>
        <a role="button">No address</a>
        <script>
          added.addEventListener("click", () => {});
          react.__reactProps$abc = { onClick() {} };
        </script>`);
      expect(labels(unreachable)).toEqual([
        '"Inline" (div)',
        '"Added" (div)',
        '"React" (div)',
        '"No address" (a)',
      ]);
    });

    it("leaves alone wrappers, labels, hidden things and one-stop groups", async () => {
      const { unreachable } = await walk(`
        <div onclick="1"><button>Inside</button></div>
        <label onclick="1">Name <input></label>
        <button disabled>Off</button>
        <button style="display:none">Hidden</button>
        <div inert><button>Inert</button></div>
        <div role="tablist"><button role="tab">One</button>
          <button role="tab" tabindex="-1">Two</button></div>
        <label><input type="radio" name="r" checked>S</label>
        <label><input type="radio" name="r">L</label>`);
      expect(labels(unreachable)).toEqual([]);
    });

    it("does not take a dialog that holds the focus for a trap", async () => {
      const result = await walk(`
        <button>Behind</button>
        <dialog id="d"><button>Yes</button><button>No</button></dialog>
        <script>d.showModal()</script>`);
      expect(result.trap).toBeUndefined();
      expect(labels(result.unreachable)).toEqual([]);
    });

    it("finds a trap that goes round in a circle", async () => {
      const { trap } = await walk(`
        <button id="one">One</button><button id="two">Two</button>
        <button>Never</button>
        <script>
          two.addEventListener("keydown", (e) => {
            if (e.key === "Tab") { e.preventDefault(); one.focus(); }
          });
        </script>`);
      expect(trap?.label).toBe('"One" (button)');
    });

    it("sees a focus style drawn on a neighbour, and one that is missing", async () => {
      const { unseen } = await walk(`
        <style>
          button:focus { outline: none }
          .glow:focus + i { background: red }
          .ring:focus { box-shadow: 0 0 0 3px blue }
        </style>
        <button class="glow">Glow</button><i>·</i>
        <button class="ring">Ring</button>
        <button>Plain</button>`);
      expect(labels(unseen)).toEqual(['"Plain" (button)']);
    });

    it("tries Enter and Space without letting the page change anything", async () => {
      posted.length = 0;
      const { dead } = await walk(`
        <button onclick="fetch('/delete', { method: 'POST' })">Delete</button>
        <div role="button" tabindex="0" id="own" onclick="1">Own keys</div>
        <div role="button" tabindex="0" onclick="1">Mouse only</div>
        <button id="eats">Eats keys</button>
        <script>
          own.addEventListener("keydown", () => fetch("/own", { method: "POST" }));
          eats.addEventListener("keydown", (e) => {
            if (e.key !== "Tab") e.preventDefault();
          });
          eats.addEventListener("keyup", (e) => e.preventDefault());
        </script>`);
      expect(labels(dead)).toEqual([
        '"Eats keys" (button)',
        '"Mouse only" (div)',
      ]);
      expect(posted).toEqual([]);
    });

    it("knows how the page itself was answered", async () => {
      const page = await browser.page();
      await page.goto(base);
      expect(await page.status()).toBe(200);
      await page.close();
    });

    it("runs the project's own axe-core", async () => {
      const source = findAxe(DESKTOP);
      expect(source).toBeDefined();
      html = `<html lang="en"><main><h1>x</h1><img src="data:,"></main>`;
      const page = await browser.page();
      await page.goto(base);
      const problems = await runAxe(page, source ?? "");
      await page.close();
      expect(problems).toEqual([
        { help: expect.stringMatching(/image/i) as string, count: 1 },
      ]);
    });

    it("signs in on a page and keeps the cookie it was given", async () => {
      const app = await startPracticeApp("closed");
      const url = new URL(app.url);
      const session = await signInOnPage(
        browser,
        {
          page: "/login",
          fields: {
            Email: "$STRANGER_A_EMAIL",
            Password: "$STRANGER_A_PASSWORD",
          },
          button: "Sign in",
        },
        "a",
        url,
        PRACTICE_ENV,
      );
      const res = await fetch(`${app.url}/api/account`, {
        headers: session.headersFor(url),
      });
      await app.stop();
      expect(res.status).toBe(200);
      expect(session.cookies).toMatchObject([
        { name: "sid", httpOnly: true, sameSite: "Lax" },
      ]);
    });
  },
);
