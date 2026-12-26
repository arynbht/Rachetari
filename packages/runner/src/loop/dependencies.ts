import { parseCard } from "@arynbht/rachetari-card";

import { holdClass } from "../pipeline/hold-class.js";
import type { StackedOn } from "../pipeline/types.js";
import type { GitRunner } from "../preflight/types.js";
import type { CardState, LoopCard } from "./types.js";

/** Every card after the cards it depends on; otherwise the given order. Cycles keep it. */
export function orderByDependencies(cards: LoopCard[]): LoopCard[] {
  const byId = new Map(cards.map((c) => [c.cardId, c]));
  const out: LoopCard[] = [];
  const seen = new Set<string>();
  const visit = (c: LoopCard, path: Set<string>): void => {
    if (seen.has(c.cardId) || path.has(c.cardId)) return;
    path.add(c.cardId);
    for (const d of c.dependsOn ?? []) {
      const dep = byId.get(d);
      if (dep) visit(dep, path);
    }
    path.delete(c.cardId);
    seen.add(c.cardId);
    out.push(c);
  };
  for (const c of cards) visit(c, new Set());
  return out;
}

/** A merge subject as git or GitHub writes it: what was merged, and into which branch. */
const MERGE_SUBJECT =
  /^Merge (?:branch|branches|remote-tracking branch|pull request) (.+?)(?: into (\S+))?$/;

/** Does this subject say `card/<id>` was merged, and not into another card's branch? */
function mergesCard(subject: string, id: string): boolean {
  const [, from = "", into = ""] = MERGE_SUBJECT.exec(subject) ?? [];
  if (/(^|\/)card\//.test(into)) return false;
  const named = from.split(/[\s',]+/);
  return named.some((n) => n === `card/${id}` || n.endsWith(`/card/${id}`));
}

/**
 * True when `card/<id>` was merged into `base`, the card is in `cards/done/`, or its file
 * there says `status: done` (what a squash-merged PR leaves, see `markCardDone`). On the
 * base's own line any merge commit naming the card counts. A merge that came in with
 * another branch counts only when its subject says the card is what was merged: a card's
 * branch also holds merges *into* it (the runner merges the base in before delivery), and
 * those can reach the base while the card is unfinished.
 */
export async function mergedOnBase(
  git: GitRunner,
  repoPath: string,
  base: string,
  id: string,
): Promise<boolean> {
  const naming = ["-E", `--grep=card/${id}([^0-9A-Za-z]|$)`, base];
  const own = await git.run(
    ["log", "--first-parent", "--merges", "-n", "1", "--format=%H", ...naming],
    repoPath,
  );
  if (own.code === 0 && own.stdout.trim() !== "") return true;
  const all = await git.run(
    ["log", "--merges", "--format=%s", ...naming],
    repoPath,
  );
  if (
    all.code === 0 &&
    all.stdout.split("\n").some((subject) => mergesCard(subject.trim(), id))
  )
    return true;
  const done = await git.run(
    ["cat-file", "-e", `${base}:cards/done/${id}.md`],
    repoPath,
  );
  if (done.code === 0) return true;
  const file = await git.run(
    ["cat-file", "-p", `${base}:cards/${id}.md`],
    repoPath,
  );
  return file.code === 0 && parseCard(file.stdout).status === "done";
}

/** True when origin has the card's branch with work `base` lacks: a PR not merged yet. */
export async function waitsOnOrigin(
  git: GitRunner,
  repoPath: string,
  base: string,
  id: string,
): Promise<boolean> {
  const theirs = `refs/remotes/origin/card/${id}`;
  const r = await git.run(
    ["log", "-n", "1", "--format=%H", theirs, "--not", base],
    repoPath,
  );
  return r.code === 0 && r.stdout.trim() !== "";
}

/**
 * Why a card may not run yet: a card it depends on is held, has not run, or is outside the
 * run and not on the base. A card is never built without its parent; one whose pull request
 * is open is built on (`stackOn`).
 */
export async function dependencyProblem(
  git: GitRunner,
  at: { repoPath: string; base: string; cards: CardState[] },
  cs: CardState,
): Promise<string | undefined> {
  for (const dep of cs.card.dependsOn ?? []) {
    const inRun = at.cards.find((c) => c.card.cardId === dep);
    if (inRun) {
      const o = inRun.outcome;
      if (o?.kind === "merged" || o?.kind === "pr-opened") continue;
      const why = !o ? "has not run" : `is held (${holdClass(o) ?? o.kind})`;
      return `depends on ${dep}, which ${why}`;
    }
    if (!(await mergedOnBase(git, at.repoPath, at.base, dep)))
      return `depends on ${dep}, which is not in this run and not merged into ${at.base}`;
  }
  return undefined;
}

/**
 * The branch to build a card on when cards it depends on are open pull requests: the one
 * that already holds the work of all the others. A problem when none does.
 */
export async function stackOn(
  git: GitRunner,
  at: { repoPath: string; cards: CardState[] },
  cs: CardState,
): Promise<{ on?: StackedOn; problem?: string }> {
  const parents = at.cards.flatMap(({ card, outcome }) =>
    (cs.card.dependsOn ?? []).includes(card.cardId) && outcome
      ? [{ branch: `card/${card.cardId}`, outcome }]
      : [],
  );
  const open = parents.flatMap(({ branch, outcome }) =>
    outcome.kind === "pr-opened" ? [{ branch, url: outcome.url }] : [],
  );
  if (open.length === 0) return {};
  const holds = async (branch: string, commit: string) =>
    (
      await git.run(
        ["merge-base", "--is-ancestor", commit, branch],
        at.repoPath,
      )
    ).code === 0;
  for (const on of open) {
    let all = true;
    for (const { branch, outcome } of parents)
      all &&= await holds(
        on.branch,
        outcome.kind === "merged" ? outcome.sha : branch,
      );
    if (all) return { on };
  }
  return {
    problem: `needs work from more than one branch; merge ${open.map((o) => o.url).join(" and ")}, then start a new run`,
  };
}
