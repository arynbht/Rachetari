import { describe, expect, it } from "vitest";

import { buildClaudeArgs, invokeAgent } from "./agent.js";
import { fakeProc } from "./fakes.js";
import {
  ALWAYS_DENIED_TOOLS,
  BUILDER_ALLOWED_TOOLS,
  REVIEWER_ALLOWED_TOOLS,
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

  it("adds configured allow rules to the built-in list (F4) and adds to, never removes, the denies", () => {
    const p = resolvePermissions("builder", {
      builder: {
        allowedTools: ["Bash(npm run:*)"],
        disallowedTools: ["Bash(rm*)"],
      },
    });
    expect(p.allowedTools).toEqual([
      ...BUILDER_ALLOWED_TOOLS,
      "Bash(npm run:*)",
    ]);
    expect(p.disallowedTools).toContain("Bash(rm*)");
    expect(p.disallowedTools).toContain("Bash(gh pr merge*)");
  });
});

describe("reviewer permissions", () => {
  it("has no Edit or Write, even if the config asks for them", () => {
    const p = resolvePermissions("reviewer", {
      reviewer: { allowedTools: ["Read", "Edit", "Write", "Bash(pnpm:*)"] },
    });
    expect(p.allowedTools).toEqual([...REVIEWER_ALLOWED_TOOLS]);
    expect(p.disallowedTools).toEqual(
      expect.arrayContaining(["Edit", "Write"]),
    );
    const d = resolvePermissions("reviewer");
    expect(d.allowedTools.some((t) => /^(Edit|Write)/.test(t))).toBe(false);
    expect(d.allowedTools).toContain("Bash(pnpm:*)");
  });
});

describe("installs are always denied", () => {
  it.each(["builder", "reviewer"] as const)(
    "%s may not run npm ci or pnpm install, even when the config allows it",
    (role) => {
      const p = resolvePermissions(role, {
        [role]: { allowedTools: ["Bash(npm ci:*)", "Bash(npm install:*)"] },
      });
      for (const c of ["npm ci", "npm install", "pnpm install", "pnpm add"])
        expect(p.disallowedTools).toContain(`Bash(${c}*)`);
    },
  );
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

describe("the repo's own check commands", () => {
  const commands = {
    lint: ["npm.cmd", "run", "lint"],
    typecheck: [],
    tests: ["uv", "run", "pytest"],
    e2e: ["sh", "-c", "rm -rf x; npm test"],
  };

  it("are allowed for both roles, exactly as the brief names them", () => {
    for (const role of ["builder", "reviewer"] as const) {
      const { allowedTools } = resolvePermissions(role, undefined, commands);
      expect(allowedTools).toContain("Bash(npm run lint:*)");
      expect(allowedTools).toContain("Bash(uv run pytest:*)");
      expect(allowedTools).not.toContain("Bash(npm:*)");
    }
  });

  it("get no rule when a shell would read them differently", () => {
    const { allowedTools } = resolvePermissions("builder", {}, commands);
    expect(allowedTools.join()).not.toContain("rm -rf");
  });

  it("still can't install packages", () => {
    const p = resolvePermissions("builder", undefined, {
      lint: ["npm", "install"],
    });
    expect(p.disallowedTools).toContain("Bash(npm install*)");
  });
});
