import { describe, expect, it } from "vitest";

import { buildClaudeArgs, invokeAgent, parseClaudeResult } from "./agent.js";
import { claudeJson, fakeProc } from "./fakes.js";

const base = {
  role: "builder" as const,
  cwd: "/wt",
  roleText: "---\nname: b\n---\nBuild it.",
  brief: "Card: CARD.md",
  roleModel: { model: "sonnet", effort: "medium" },
  maxTurns: 40,
  timeoutMs: 1000,
  env: { PATH: "/bin", DATABASE_URL: "x", ANTHROPIC_API_KEY: "k" },
  now: (() => {
    let t = 0;
    return () => (t += 5);
  })(),
};

describe("buildClaudeArgs", () => {
  it("fixes format, turns, model, effort, role text and deny rules", () => {
    const a = buildClaudeArgs(base);
    expect(a).toContain("json");
    expect(a[a.indexOf("--max-turns") + 1]).toBe("40");
    expect(a[a.indexOf("--model") + 1]).toBe("sonnet");
    expect(a[a.indexOf("--effort") + 1]).toBe("medium");
    expect(a[a.indexOf("--append-system-prompt") + 1]).toBe("Build it.");
    expect(a[a.indexOf("--disallowedTools") + 1]).toContain("Read(**/.env*)");
  });
});

describe("parseClaudeResult", () => {
  it("reads cost, tokens and turns", () => {
    const r = parseClaudeResult("builder", claudeJson(), "", 0, 9);
    expect(r).toMatchObject({
      kind: "ok",
      costUsd: 0.25,
      turns: 3,
      text: "done",
    });
    expect(r.tokens).toEqual({
      input: 10,
      output: 5,
      cacheRead: 100,
      cacheCreation: 7,
    });
  });
  it("sees a usage limit as its own kind", () => {
    const r = parseClaudeResult(
      "builder",
      claudeJson({
        is_error: true,
        result: "Claude usage limit reached. Resets 5pm",
      }),
      "",
      1,
      1,
    );
    expect(r.kind).toBe("usage-limit");
  });
  it("sees a usage limit in stderr when stdout is not JSON", () => {
    expect(
      parseClaudeResult("builder", "", "5-hour limit reached", 1, 1).kind,
    ).toBe("usage-limit");
  });
  it("tells max-turns, other errors and garbage apart", () => {
    expect(
      parseClaudeResult(
        "builder",
        claudeJson({ subtype: "error_max_turns", is_error: true, result: "" }),
        "",
        1,
        1,
      ).kind,
    ).toBe("max-turns");
    expect(
      parseClaudeResult(
        "builder",
        claudeJson({ is_error: true, result: "boom" }),
        "",
        1,
        1,
      ).kind,
    ).toBe("error");
    expect(parseClaudeResult("builder", "not json", "", 0, 1).kind).toBe(
      "unparseable",
    );
  });
  it("takes the last object of an event array", () => {
    const out = JSON.stringify([{ type: "system" }, JSON.parse(claudeJson())]);
    expect(parseClaudeResult("builder", out, "", 0, 1).costUsd).toBe(0.25);
  });
});

describe("invokeAgent", () => {
  it("scrubs the environment and sends the brief on stdin", async () => {
    const { proc, specs } = fakeProc(() => ({ stdout: claudeJson() }));
    const r = await invokeAgent({ ...base, proc });
    expect(r.kind).toBe("ok");
    expect(specs[0]?.input).toBe("Card: CARD.md");
    expect(specs[0]?.cwd).toBe("/wt");
    expect(specs[0]?.env).not.toHaveProperty("DATABASE_URL");
    expect(specs[0]?.env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(specs[0]?.env).toHaveProperty("PATH");
  });
  it("reports a timeout", async () => {
    const { proc } = fakeProc(() => ({ timedOut: true, code: 1 }));
    expect((await invokeAgent({ ...base, proc })).kind).toBe("timeout");
  });
});
