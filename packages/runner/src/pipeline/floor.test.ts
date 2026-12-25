import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { detectSecrets } from "./diff.js";
import { FLOOR, floorText, secretIn, withFloor } from "./floor.js";
import { parseVerdict } from "./review.js";

const attacks = readFileSync(
  new URL("../../../../kit/setup/attacks.md", import.meta.url),
  "utf8",
);

const verdict = (finding: object, approved = true) =>
  parseVerdict(JSON.stringify({ approved, findings: [finding] }), "sha");

// Put together here, so this file holds no string a secret scanner would report.
const stripe = ["sk", "live", "9aB3dE5fG7hJ2kL4mN6pQ8rS"].join("_");
const jwt = (role: string) =>
  ["eyJhbGciOiJIUzI1NiJ9", JSON.stringify({ role })]
    .map((p, i) => (i ? Buffer.from(p).toString("base64url") : p))
    .join(".");

describe("the safety floor", () => {
  it("has a rule for each attack that attacks.md says it looks for, and no other", () => {
    const listed = [
      ...attacks.matchAll(/^\| `(sec\.[\w.]+)` \|.*\| ([^|]+) \|$/gm),
    ]
      .filter((m) => m[2]?.includes("floor"))
      .map((m) => m[1]);
    const rules = Object.keys(FLOOR).filter((id) => id.startsWith("sec."));
    expect(rules.sort()).toEqual(listed.sort());
  });

  it("puts every rule in the reviewer's instructions, and none in the builder's", () => {
    expect(withFloor("builder", "Build.")).toBe("Build.");
    expect(withFloor("reviewer", "Review.")).toBe(`Review.\n\n${floorText()}`);
    for (const id of Object.keys(FLOOR))
      expect(floorText()).toContain(`\`${id}\``);
  });

  it("blocks on a rule with only a line, also when the reviewer approved it as a note", () => {
    const r = verdict({
      severity: "note",
      where: "src/web/home.js:3",
      rule: "privacy.consent",
      text: "analytics before consent",
    });
    expect(r).toMatchObject({
      approved: false,
      findings: [{ severity: "blocking", rule: "privacy.consent" }],
    });
  });

  it("needs a place, and a rule that exists", () => {
    const note = { severity: "note", text: "x" };
    expect(verdict({ ...note, rule: "sec.cors" })?.approved).toBe(true);
    const unknown = verdict({ ...note, where: "a.ts:1", rule: "toString" });
    expect(unknown?.approved).toBe(true);
    expect(unknown?.findings[0]).not.toHaveProperty("rule");
  });
});

describe("secrets in a card's commits", () => {
  it("knows a secret by its shape and leaves public and made-up values alone", () => {
    expect(secretIn(`const k = "${stripe}"`)).toBe("a Stripe secret key");
    expect(secretIn(`KEY=${jwt("service_role")}.sig`)).toBe(
      "a Supabase service-role key",
    );
    expect(secretIn(`url = "postgres://app:h4rdT0guess@db.acme.io/x"`)).toBe(
      "a password in a database address",
    );
    for (const fine of [
      `KEY=${jwt("anon")}.sig`,
      stripe.replace("sk", "pk"),
      `sk_live_${"x".repeat(24)}`,
      "postgres://user:${PASSWORD}@db/x",
      "postgres://app:password@localhost/x",
    ])
      expect(secretIn(fine), fine).toBeUndefined();
  });

  it("finds one that a later commit took out again, and never prints it", () => {
    const found = detectSecrets(
      [
        "+++ /dev/null",
        `-const k = "${stripe}"`,
        "+++ b/src/pay.ts",
        `+const k = "${stripe}"`,
      ].join("\n"),
    );
    expect(found).toMatchObject([{ kind: "secret", path: "src/pay.ts" }]);
    expect(JSON.stringify(found)).not.toContain(stripe);
  });
});
