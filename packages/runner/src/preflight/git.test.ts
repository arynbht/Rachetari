import { describe, expect, it } from "vitest";

import { createGitRunner, GIT_ENV } from "./git.js";

// The runner is pointed at node so no real git is needed.
const node = (timeoutMs?: number) =>
  createGitRunner({
    bin: process.execPath,
    env: { PATH: process.env["PATH"], GIT_TERMINAL_PROMPT: "1" },
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });

describe("createGitRunner", () => {
  it("returns output and sets the no-prompt variables over the caller's", async () => {
    const r = await node().run(
      [
        "-e",
        "console.log(process.env.GIT_TERMINAL_PROMPT + process.env.GCM_INTERACTIVE)",
      ],
      process.cwd(),
    );
    expect(r).toMatchObject({ code: 0, timedOut: false });
    expect(r.stdout.trim()).toBe(
      `${GIT_ENV.GIT_TERMINAL_PROMPT}${GIT_ENV.GCM_INTERACTIVE}`,
    );
  });
  it("reports a non-zero exit", async () => {
    const r = await node().run(["-e", "process.exit(3)"], process.cwd());
    expect(r).toMatchObject({ code: 3, timedOut: false });
  });
  it("kills a call past the timeout", async () => {
    const r = await node(300).run(
      ["-e", "setInterval(() => {}, 1000)"],
      process.cwd(),
    );
    expect(r.timedOut).toBe(true);
    expect(r.code).not.toBe(0);
  });
});
