import { describe, expect, it } from "vitest";

import { checkCleanCheckout } from "./checks.js";
import { fakeDeps } from "./fakes.js";

const status = (stdout: string) =>
  checkCleanCheckout(fakeDeps({ git: { stdout } }), "/r/app");

describe("clean-checkout and the runner's own state", () => {
  it("passes when only .rachetari/ is untracked", async () => {
    expect((await status("?? .rachetari/\n")).status).toBe("pass");
  });
  it("still fails on a real change next to .rachetari/", async () => {
    const r = await status("?? .rachetari/\n M src/a.ts\n");
    expect(r.status).toBe("fail");
    expect(r.reason).toContain("1 uncommitted change(s), first:  M src/a.ts");
  });
  it("does not ignore lookalikes or tracked changes inside .rachetari/", async () => {
    expect((await status("?? .rachetari-old/\n")).status).toBe("fail");
    expect((await status("?? x/.rachetari/\n")).status).toBe("fail");
    expect((await status(" M .rachetari/run.json\n")).status).toBe("fail");
    expect((await status("?? .rachetari\n")).status).toBe("fail");
  });
});
