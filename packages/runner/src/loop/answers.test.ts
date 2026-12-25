import { describe, expect, it } from "vitest";

import {
  fakeGit,
  type GitRule,
  fakePipelineDeps,
  fakeProc,
} from "../pipeline/fakes.js";
import type { CardRunInput, HeldReason, Outcome } from "../pipeline/types.js";
import { applyAnswers, readAnswers, retryOnResume } from "./answers.js";
import { renderQuestions } from "./report.js";
import { resume } from "./run-loop.js";
import { parseRunState } from "./store.js";
import type { CardState, LoopDeps, LoopInput, RunState } from "./types.js";

const held = (reason: HeldReason, detail = "why?"): Outcome => ({
  kind: "held",
  reason,
  detail,
});
const card = (
  cardId: string,
  outcome?: Outcome,
  dependsOn?: string[],
): CardState => ({
  card: {
    cardId,
    cardPath: `cards/${cardId}.md`,
    cardText: "",
    filesInScope: ["src/"],
    gate: "low",
    ...(dependsOn ? { dependsOn } : {}),
  },
  status: outcome ? "done" : "pending",
  ...(outcome ? { step: "done", outcome } : {}),
});
const run = (cards: CardState[], over: Partial<RunState> = {}): RunState => ({
  v: 1,
  runId: "r1",
  startedAt: 0,
  status: "complete",
  usage: { cards: 0, reviewableLines: 0 },
  cards,
  ...over,
});
const asked = held("builder-question");
/** questions.md with `text` in place of each card's `Answer:` line. */
const filled = (state: RunState, by: Record<string, string>): string =>
  Object.entries(by).reduce((q, [id, text]) => {
    const at = q.indexOf("Answer:", q.indexOf(`## ${id} · `));
    return q.slice(0, at) + text + q.slice(at + "Answer:".length);
  }, renderQuestions(state));

describe("readAnswers", () => {
  const state = run([card("a", asked), card("b", held("out-of-scope"))], {
    stashes: ["one"],
  });
  const read = (text: string) => Object.fromEntries(readAnswers(text, state));

  it("takes the text after Answer: and below it, up to the next section", () => {
    const text = filled(state, {
      a: "Answer: yes\n\n## My reasons\n\nAnswer: is a word too",
      b: "Answer:\nno",
    });
    expect(read(text)).toEqual({
      a: "yes\n\n## My reasons\n\nAnswer: is a word too",
      b: "no",
    });
  });

  it("reads a file saved with CRLF, a byte order mark or a broken separator", () => {
    const text = filled(state, { a: "Answer: yes\nand more" });
    expect(read(text.replaceAll("\n", "\r\n"))).toEqual({ a: "yes\nand more" });
    expect(read(`\uFEFF${text}`)).toEqual({ a: "yes\nand more" });
    expect(read(text.replaceAll("·", "Â·"))).toEqual({ a: "yes\nand more" });
  });

  it("reads nothing from an empty answer, a missing file or another run's file", () => {
    expect(read(filled(state, { a: "Answer:   \n\n" }))).toEqual({});
    expect(readAnswers(undefined, state).size).toBe(0);
    const other = filled(run(state.cards, { runId: "r0" }), { a: "Answer: y" });
    expect(read(other)).toEqual({});
  });
});

describe("retryOnResume (trial F49)", () => {
  it("reopens cards the machine held before they started, and those under them", () => {
    const state = run([
      card("a", held("worktree-failed")),
      card("b", held("parent-held"), ["a"]),
      card("c", held("preflight")),
      card("d", held("checks-failed-twice")),
      card("e", held("parent-held"), ["d"]),
    ]);
    const r = retryOnResume(state);
    expect(r.again).toEqual(["a", "c"]);
    expect(r.state.cards.map((c) => c.status)).toEqual([
      "pending",
      "pending",
      "pending",
      "done",
      "done",
    ]);
  });

  it("sends a card that was built but not delivered back to its review, not to a builder", () => {
    const r = retryOnResume(
      run([card("a", held("push-failed")), card("b", held("pr-failed"))]),
    );
    expect(r.again).toEqual(["a", "b"]);
    for (const c of r.state.cards)
      expect(c).toMatchObject({ status: "running", step: "pre-checked" });
  });
});

describe("applyAnswers", () => {
  it("adds the files the owner allows to the card's scope, and only those (trial F50)", () => {
    const state = run([card("a", asked), card("b", asked)]);
    const text = filled(state, {
      a: "Answer: yes, change src/x.ts\nAllow files: `lib/a.test.ts`, src/",
      b: "Answer: no, leave lib/b.ts alone",
    });
    const scope = applyAnswers(state, text).state.cards.map(
      (c) => c.card.filesInScope,
    );
    expect(scope).toEqual([["src/", "lib/a.test.ts"], ["src/"]]);
  });

  it("reopens only an answered builder's question; every other hold stays", () => {
    const reasons: HeldReason[] = [
      "out-of-scope",
      "stop-and-ask",
      "card-refused",
      "review-blocked",
      "checks-failed-twice",
      "over-budget",
    ];
    const state = run(reasons.map((r) => card(r, held(r))));
    const text = filled(state, {
      "out-of-scope": "Answer: yes",
      "stop-and-ask": "Answer: yes",
      "card-refused": "Answer: yes",
    });
    expect(applyAnswers(state, text)).toEqual({
      state,
      answered: [],
      waiting: [],
    });
  });

  it("leaves a run with no held cards as it is, and loads an old run.json", () => {
    const old = parseRunState(
      JSON.stringify(run([card("a", { kind: "merged", sha: "m" }), card("b")])),
    )!;
    expect(applyAnswers(old, renderQuestions(old)).state).toEqual(old);
    expect(applyAnswers(old, undefined).state).toEqual(old);
  });

  it("frees the cards under it, at any depth, but not one held for itself", () => {
    const under = held("parent-held");
    const state = run([
      card("a", asked),
      card("b", under, ["a"]),
      card("c", under, ["b"]),
      card("d", held("review-blocked"), ["a"]),
      card("x", asked),
      card("y", under, ["x"]),
    ]);
    const r = applyAnswers(state, filled(state, { a: "Answer: yes" }));
    expect(r.answered).toEqual([{ cardId: "a", answer: "yes" }]);
    expect(r.waiting).toEqual(["x"]);
    expect(r.state.cards.map((c) => c.status)).toEqual([
      "pending",
      "pending",
      "pending",
      "done",
      "done",
      "done",
    ]);
    expect(state.cards[0]?.status).toBe("done");
  });
});

describe("resuming an answered card", () => {
  const QUESTIONS = "/r/app/.rachetari/questions.md";
  function setup(outcomes: Outcome[], rules: GitRule[] = []) {
    const g = fakeGit([
      ...rules,
      [(a) => a[0] === "rev-parse", { stdout: "tip\n" }],
      [(a) => a[0] === "rev-list", { stdout: "0\n" }],
    ]);
    const files = new Map<string, string>();
    const ran: CardRunInput[] = [];
    let during = () => {};
    const deps: LoopDeps = {
      pipeline: fakePipelineDeps(g.git, fakeProc(() => ({})).proc),
      preflight: undefined as never,
      store: {
        writeAtomic: (p, t) => Promise.resolve(void files.set(p, t)),
        readText: (p) => Promise.resolve(files.get(p)),
      },
      preflightFn: () => Promise.resolve({ ok: true, results: [] }),
      wait: () => Promise.resolve(),
      runCardFn: (_d, i) => {
        ran.push(i);
        during();
        return Promise.resolve({
          cardId: i.cardId,
          outcome: outcomes.shift() ?? { kind: "merged", sha: "m" },
          agents: [],
          fixRounds: 0,
          startedAt: 0,
          endedAt: 1,
        });
      },
    };
    const input: LoopInput = {
      repoPath: "/r/app",
      rachetariJsonPath: "/r/app/rachetari.json",
      cards: [],
      config: { riskPaths: {}, review: "per-card" },
    };
    const go = (state: RunState) => {
      const text = files.get(QUESTIONS);
      return resume(deps, input, applyAnswers(state, text).state);
    };
    const dropped = () =>
      g.calls.filter((c) => c.args.join(" ") === "branch -D card/a").length;
    return {
      files,
      ran,
      go,
      calls: g.calls,
      dropped,
      whileRunning: (f: () => void) => (during = f),
    };
  }
  const state = run([card("a", asked), card("b", held("builder-question"))]);
  const given = [{ question: "why?", answer: "yes" }];

  it("keeps its branch, neither tagged nor dropped, and passes the answer on", async () => {
    const s = setup([]);
    s.files.set(QUESTIONS, filled(state, { a: "Answer: yes" }));
    await s.go(state);
    expect(s.ran.map((i) => [i.cardId, i.answers])).toEqual([["a", given]]);
    expect(s.calls.some((c) => c.args[0] === "tag")).toBe(false);
    expect(s.dropped()).toBe(0);
  });

  it("keeps what the owner writes under another question while it runs", async () => {
    const s = setup([]);
    s.files.set(QUESTIONS, filled(state, { a: "Answer: yes" }));
    s.whileRunning(() => {
      const now = s.files.get(QUESTIONS) ?? "";
      expect(now).not.toContain("## a · ");
      s.files.set(QUESTIONS, now.replace("Answer:", "Answer: later\nthought"));
    });
    const sum = await s.go(state);
    const after = applyAnswers(sum.state, s.files.get(QUESTIONS));
    expect(after.answered).toEqual([{ cardId: "b", answer: "later\nthought" }]);
  });

  it("keeps the branch and the answer when a usage limit stops it again", async () => {
    const s = setup([{ kind: "stopped", reason: "usage-limit", detail: "l" }]);
    s.files.set(QUESTIONS, filled(state, { a: "Answer: yes" }));
    await s.go(state);
    const saved = parseRunState(s.files.get("/r/app/.rachetari/run.json"))!;
    await s.go(saved);
    expect(s.ran.map((i) => i.answers)).toEqual([given, given]);
    expect(s.dropped()).toBe(0);
  });

  it("tags the held work before an infrastructure retry rebuilds the card", async () => {
    const s = setup([held("builder-failed")]);
    s.files.set(QUESTIONS, filled(state, { a: "Answer: yes" }));
    const sum = await s.go(state);
    const cmds = s.calls.map((c) => c.args.join(" "));
    const tag = cmds.indexOf("tag -f rachetari/held/a/r1 refs/heads/card/a");
    expect(tag).toBeGreaterThan(-1);
    expect(cmds.indexOf("branch -D card/a")).toBeGreaterThan(tag);
    expect(s.ran.map((i) => i.answers)).toEqual([given, given]);
    expect(sum.cards[0]?.outcome.kind).toBe("merged");
  });
});
