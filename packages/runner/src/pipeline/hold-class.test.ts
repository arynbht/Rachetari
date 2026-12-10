import { describe, expect, it } from "vitest";

import { holdClass } from "./hold-class.js";

describe("holdClass", () => {
  it("sorts every hold into its class; delivered cards have none", () => {
    const h = (reason: string) =>
      holdClass({ kind: "held", reason: reason as never, detail: "" });
    expect(h("push-failed")).toBe("infra");
    expect(h("merge-conflict")).toBe("infra");
    expect(h("checks-failed-twice")).toBe("check");
    expect(h("review-blocked")).toBe("review");
    expect(h("out-of-scope")).toBe("scope");
    expect(h("stop-and-ask")).toBe("question");
    expect(h("card-refused")).toBe("question");
    expect(h("parent-held")).toBe("blocked");
    expect(holdClass({ kind: "stopped", reason: "timeout", detail: "" })).toBe(
      "infra",
    );
    expect(holdClass({ kind: "merged", sha: "s" })).toBeUndefined();
    expect(holdClass({ kind: "pr-opened", url: "u" })).toBeUndefined();
  });
});
