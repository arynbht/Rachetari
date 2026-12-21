import { describe, expect, it } from "vitest";

import { createProcessRunner } from "./process.js";

const node = (script: string, timeoutMs = 5000) => ({
  bin: process.execPath,
  args: ["-e", script],
  cwd: process.cwd(),
  env: { ...(process.env as Record<string, string>) },
  timeoutMs,
});

describe("createProcessRunner", () => {
  it("feeds stdin and captures output and exit code", async () => {
    const r = await createProcessRunner().run({
      ...node(
        "process.stdin.on('data',d=>{process.stdout.write(String(d).toUpperCase());process.exit(3)})",
      ),
      input: "hi",
    });
    expect(r).toMatchObject({ code: 3, stdout: "HI", timedOut: false });
  });
  it("kills a child that outlives its timeout", async () => {
    const r = await createProcessRunner().run(
      node("setTimeout(()=>{},60000)", 200),
    );
    expect(r.timedOut).toBe(true);
  });
  it("reports a missing program", async () => {
    const r = await createProcessRunner().run({
      ...node(""),
      bin: "no-such-program-xyz",
    });
    expect(r.code).toBe(1);
  });
});
