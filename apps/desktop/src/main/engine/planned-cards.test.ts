// The cards /plan writes (cards/T-NNNN.md on develop) on the Tasks board.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { kitFixture, type KitFixture } from "../../../test/kit-fixture";
import { buildCard, mergeCard, planCards } from "../../../test/run-fixture";
import type { TaskItem } from "../../shared/ipc";
import { type KitSnapshot, readKit } from "../kit/watch";
import { needsYouItems, nowState } from "./now";
import { taskDetail, taskItems } from "./tasks";

let fx: KitFixture;
let snapshot: KitSnapshot;
let items: TaskItem[];
const only = (id: string) => {
  const found = items.filter((i) => i.id === id);
  expect(found.map((i) => i.id)).toEqual([id]);
  return found[0]!;
};

beforeAll(async () => {
  fx = kitFixture();
  planCards(fx, [
    { id: "T-0101", title: "feat: first" },
    { id: "T-0102", title: "feat: second", dependsOn: ["T-0101"] },
    { id: "T-0103", title: "feat: third", dependsOn: ["T-0101", "T-0102"] },
    { id: "T-0104", title: "feat: risky", status: "draft", risk: "needs-you" },
    { id: "T-0105", title: "feat: by hand", status: "done" },
    { id: "T-0106", title: "feat: branch left behind" },
  ]);
  fx.commitOnDevelop("local", "cards/TEMPLATE.md", "# T-NNNN · <title>\n");
  fx.commitOnDevelop("local", "cards/T-0107.md", "this isn't a card\n");
  buildCard(fx, { id: "T-0101", title: "feat: first" });
  mergeCard(fx, "T-0101");
  buildCard(fx, { id: "T-0106", title: "feat: branch left behind" });
  mergeCard(fx, "T-0106", true);
  buildCard(fx, {
    id: "T-0102",
    title: "feat: second",
    dependsOn: ["T-0101"],
    evidence: "- A1: `pnpm test` → 4 passed",
  });
  // The fast lane's card is on its branch only.
  buildCard(fx, { id: "T-0108", title: "fix: fast lane" });
  snapshot = await readKit(fx.repo);
  items = taskItems(snapshot);
}, 60_000);
afterAll(() => fx.remove());

describe("cards /plan wrote", { timeout: 30_000 }, () => {
  it("are on the board once each, in their column, with what they depend on", () => {
    expect(only("T-0103")).toMatchObject({
      title: "feat: third",
      column: "ready",
      status: "ready",
      branch: null,
      file: "cards/T-0103.md",
      dependsOn: [
        { id: "T-0101", done: true },
        { id: "T-0102", done: false },
      ],
    });
    expect(only("T-0104").column).toBe("draft");
    expect(only("T-0102")).toMatchObject({
      title: "feat: second",
      column: "ready",
      branch: "card/T-0102",
      file: "cards/T-0102.md",
    });
    expect(only("T-0108")).toMatchObject({
      title: "fix: fast lane",
      branch: "card/T-0108",
    });
    expect(items.some((i) => i.title === "No CARD.md yet")).toBe(false);
    expect(items.some((i) => i.title === "<title>")).toBe(false);
  });

  it("show as done once merged into develop, or when they say so", () => {
    expect(only("T-0101")).toMatchObject({ column: "done", status: "merged" });
    expect(only("T-0101").updated).not.toBeNull();
    expect(only("T-0105")).toMatchObject({ column: "done", status: "done" });
    expect(only("T-0106")).toMatchObject({ column: "done", status: "merged" });
  });

  it("open in full, from develop, from their branch and once merged", async () => {
    const planned = await taskDetail(fx.repo, snapshot, only("T-0103").key);
    expect(planned.error).toBeNull();
    expect(planned.card).toMatchObject({
      why: "The day doc asks for it.",
      filesInScope: ["`src/app.ts`"],
      decisions: [],
    });
    expect(planned.commits).toHaveLength(1);

    const built = await taskDetail(fx.repo, snapshot, only("T-0102").key);
    expect(built.card?.evidence).toBe("- A1: `pnpm test` → 4 passed");
    expect(built.commits.map((c) => c.subject)).toEqual(["feat: build T-0102"]);

    const merged = await taskDetail(fx.repo, snapshot, only("T-0101").key);
    expect(merged.card?.title).toBe("feat: first");
  });

  it("say what to do where the card is, and an unreadable one says so", () => {
    const needs = needsYouItems(snapshot);
    expect(needs.find((n) => n.id === "T-0104")).toMatchObject({
      kind: "approve",
      todo: "Set status to ready in cards/T-0104.md on develop.",
    });
    expect(only("T-0104").needs.map((n) => n.kind)).toEqual(["approve"]);
    expect(only("T-0107")).toMatchObject({ unreadable: true });
    expect(needs.find((n) => n.id === "card/T-0107")).toMatchObject({
      kind: "unreadable",
      title: "cards/T-0107.md can't be read",
    });
  });

  it("count as cards on Now, and leave the v1 cards as they were", () => {
    const now = nowState(fx.repo, snapshot, true, null);
    expect(now.cards.map((c) => c.id)).toContain("T-0103");
    expect(only("T-0003")).toMatchObject({
      column: "progress",
      branch: "card/T-0003",
      file: null,
    });
    expect(only("T-0002").column).toBe("done");
  });
});
