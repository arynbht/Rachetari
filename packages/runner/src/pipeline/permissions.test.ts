import { describe, expect, it } from "vitest";

import { buildClaudeArgs, invokeAgent } from "./agent.js";
import { fakeProc } from "./fakes.js";
import {
  ALWAYS_DENIED_TOOLS,
  assertSafeMode,
  resolvePermissions,
} from "./permissions.js";

const base = {
  roleModel: { model: "sonnet", effort: "medium" },
  maxTurns: 10,
  roleText: "Build it.",
};
const flag = (a: string[], f: string) => a[a.indexOf(f) + 1] ?? "";

describe("builder permissions", () => {
  it("defaults to acceptEdits with an allowlist and the deny rules", () => {
    const a = buildClaudeArgs({ ...base, role: "builder" });
    expect(flag(a, "--permission-mode")).toBe("acceptEdits");
    const allow = flag(a, "--allowedTools").split(",");
    expect(allow).toEqual(
      expect.arrayContaining([
        "Edit",
        "Write",
        "Read",
        "Grep",
        "Glob",
        "Bash(pnpm:*)",
        "Bash(git commit:*)",
      ]),
    );
    const deny = flag(a, "--disallowedTools").split(",");
    for (const d of ALWAYS_DENIED_TOOLS) expect(deny).toContain(d);
    expect(deny).toContain("Read(**/.env*)");
    expect(deny).toEqual(
      expect.arrayContaining([
        "Bash(gh pr merge*)",
        "Bash(gh pr ready*)",
        "Bash(git push*main*)",
        "Bash(git push*staging*)",
        "Bash(git push --force*)",
        "Bash(git push -f*)",
      ]),
    );
  });

  it("never passes a bypass flag", () => {
    const a = buildClaudeArgs({ ...base, role: "builder" });
    expect(a.join(" ")).not.toMatch(/dangerously|bypass/i);
  });

  it("applies configured allow rules and adds to, never removes, the denies", () => {
    const p = resolvePermissions("builder", {
      builder: { allowedTools: ["Read"], disallowedTools: ["Bash(rm*)"] },
    });
    expect(p.allowedTools).toEqual(["Read"]);
    expect(p.disallowedTools).toContain("Bash(rm*)");
    expect(p.disallowedTools).toContain("Bash(gh pr merge*)");
  });
});

describe("reviewer permissions", () => {
  it("has no Edit or Write, even if the config asks for them", () => {
    const p = resolvePermissions("reviewer", {
      reviewer: { allowedTools: ["Read", "Edit", "Write", "Bash(pnpm:*)"] },
    });
    expect(p.allowedTools).toEqual(["Read", "Bash(pnpm:*)"]);
    expect(p.disallowedTools).toEqual(
      expect.arrayContaining(["Edit", "Write"]),
    );
    const d = resolvePermissions("reviewer");
    expect(d.allowedTools.some((t) => /^(Edit|Write)/.test(t))).toBe(false);
    expect(d.allowedTools).toContain("Bash(pnpm:*)");
  });
});

describe("bypass modes are refused", () => {
  it.each([
    "bypassPermissions",
    "dangerously-skip-permissions",
    "--dangerously-skip-permissions",
    "BypassPermissions",
  ])("%s", (mode) => {
    expect(() => assertSafeMode(mode)).toThrow(/refusing|invalid/);
    expect(() => resolvePermissions("builder", { mode })).toThrow();
    expect(() => buildClaudeArgs({ ...base, permissions: { mode } })).toThrow();
  });

  it("accepts other plain modes", () => {
    expect(assertSafeMode("acceptEdits")).toBe("acceptEdits");
  });

  it("invokeAgent starts no process and returns an error result", async () => {
    const p = fakeProc(() => ({}));
    const r = await invokeAgent({
      role: "builder",
      cwd: "/w",
      roleText: "x",
      brief: "b",
      roleModel: base.roleModel,
      maxTurns: 1,
      timeoutMs: 1000,
      env: {},
      permissions: { mode: "bypassPermissions" },
      now: () => 0,
      proc: p.proc,
    });
    expect(r.kind).toBe("error");
    expect(p.specs).toHaveLength(0);
  });
});
