// Tasks adapter: every card where it stands, from the snapshot the Now hub
// already reads (so no repo is polled twice), and one card in full. A card in
// the runner's current or last run stands where the run has it. A card is
// looked up by the key the board gave it, never by a path the renderer sends,
// so a record can only be read from the repo's own cards. Nothing here writes.
import type { KitSnapshot } from "../kit/watch";
import { needsYouItems } from "./now";
import { questionParts } from "../kit/parse";
import { cardRef, readCardCommits, readDoneCard } from "../kit/source";
import type {
  NeedsYouItem,
  NowQuestion,
  TaskCard,
  TaskColumn,
  TaskDetail,
  TaskItem,
  TasksState,
} from "../../shared/ipc";
import type { RunCard } from "../../shared/run";
import { runCardOf } from "./run-needs";

/** The board column a card's Status puts it in. */
export function columnOf(status: string, pr: number | null): TaskColumn {
  switch (status.trim().toLowerCase()) {
    case "draft":
      return "draft";
    case "ready":
      return "ready";
    case "in progress":
      return "progress";
    case "blocked":
      return "blocked";
    case "done":
      return pr === null ? "done" : "pr";
    default:
      // A status the template doesn't list: a person has to look at it.
      return "blocked";
  }
}

/** The board column a run puts a card in, or null to leave it to its Status. */
function runColumn(run: RunCard | null): TaskColumn | null {
  switch (run?.step) {
    case "building":
    case "checks":
    case "review":
    case "merging":
      return "progress";
    case "held":
    case "stopped":
      return "blocked";
    case "pr":
      return "pr";
    case "merged":
      return "done";
    default:
      return null;
  }
}

const prNumber = (url: string | null | undefined): number | null => {
  const n = /\/pull\/(\d+)/.exec(url ?? "")?.[1];
  return n ? Number(n) : null;
};

/** What a Needs you item says on the board, in a few words. */
function needLabel(item: NeedsYouItem, snapshot: KitSnapshot): string {
  switch (item.kind) {
    case "approve":
      return "Needs your approval";
    case "question": {
      if (item.answered) return "Answered: resume the run";
      if (runCardOf(snapshot, item.id)?.held) return "Builder's question";
      const card = snapshot.cards.find((c) => c.branch === item.branch)?.card;
      const open = card?.questions.filter((q) => q.open).length ?? 0;
      return open === 0
        ? "Blocked, no question written"
        : `${open} open question${open === 1 ? "" : "s"}`;
    }
    case "merge":
      return "PR to merge";
    case "unreadable":
      return "Can't be read";
    case "held":
      return "Held overnight";
    case "run-held":
      return "Held by the runner";
  }
}

/** A live card on the board: where its run has it, else where its Status does. */
function liveItem(
  c: KitSnapshot["cards"][number],
  snapshot: KitSnapshot,
  landed: ReadonlySet<string>,
  needs: TaskItem["needs"],
): TaskItem {
  const branch = c.where === "planned" ? null : c.branch;
  const file = c.file ?? null;
  const run = c.card ? runCardOf(snapshot, c.card.id) : null;
  const pr = prNumber(run?.prUrl) ?? c.card?.pr ?? null;
  return c.card
    ? {
        key: `branch:${c.branch}`,
        id: c.card.id,
        title: c.card.title,
        column: runColumn(run) ?? columnOf(c.card.status, pr),
        status: c.card.status,
        heldBy: c.card.heldBy,
        branch,
        file,
        dependsOn: c.card.dependsOn.map((id) => ({
          id,
          done: landed.has(id),
        })),
        run,
        updated: c.lastCommitAt,
        pr,
        unreadable: false,
        source: "card",
        needs,
      }
    : c.drafting
      ? {
          key: `branch:${c.branch}`,
          id: /T-\d{4,}/.exec(c.branch)?.[0] ?? c.branch,
          title: "No CARD.md yet",
          column: "draft",
          status: "drafting",
          heldBy: null,
          branch: c.branch,
          file: null,
          dependsOn: [],
          run: null,
          updated: c.lastCommitAt,
          pr: null,
          unreadable: false,
          source: "card",
          needs,
        }
      : {
          key: `branch:${c.branch}`,
          id: /T-\d{4,}/.exec(c.branch)?.[0] ?? c.branch,
          title: `${file ?? "CARD.md"} can't be read`,
          column: "blocked",
          status: "unreadable",
          heldBy: null,
          branch,
          file,
          dependsOn: [],
          run: null,
          updated: c.lastCommitAt,
          pr: null,
          unreadable: true,
          source: "card",
          needs,
        };
}

/** Every card in the repo, in board order within each column. */
export function taskItems(snapshot: KitSnapshot): TaskItem[] {
  // What waits on the owner, as Now's Needs you lists it, by branch.
  const waiting = needsYouItems(snapshot);
  const needsOf = (branch: string): TaskItem["needs"] =>
    waiting
      .filter((n) => n.branch === branch)
      .map((n) => ({
        kind: n.kind,
        label: needLabel(n, snapshot),
        todo: n.todo,
      }));
  const nextUp = (snapshot.backlog?.nextUp ?? []).map((line, i): TaskItem => ({
    key: `next-up:${i + 1}`,
    id: `Next up ${i + 1}`,
    title: line,
    column: "next",
    status: "next up",
    heldBy: null,
    branch: null,
    file: null,
    dependsOn: [],
    run: null,
    updated: null,
    pr: null,
    unreadable: false,
    source: "next-up",
    needs: [],
  }));
  const landed = new Set(snapshot.done.map((d) => d.id));
  const live = snapshot.cards.map((c) =>
    liveItem(c, snapshot, landed, needsOf(c.branch)),
  );
  // A card whose branch is still live is shown from its branch, not twice.
  const liveIds = new Set(live.map((i) => i.id));
  const done = snapshot.done
    .filter((d) => !liveIds.has(d.id))
    .map((d): TaskItem => ({
      key: `done:${d.path}`,
      id: d.id,
      title: d.title,
      column: "done",
      status: d.status,
      heldBy: null,
      branch: null,
      file: d.path.startsWith("cards/done/") ? null : d.path,
      dependsOn: [],
      run: runCardOf(snapshot, d.id),
      updated: d.closedAt,
      pr: d.pr,
      unreadable: d.status === "unreadable",
      source: "done",
      needs: [],
    }));
  return [...nextUp, ...live, ...done];
}

export function tasksState(
  repoPath: string,
  snapshot: KitSnapshot,
  ready: boolean,
  error: string | null,
): TasksState {
  return {
    repoPath,
    ready,
    error,
    items: taskItems(snapshot),
    display: snapshot.display,
  };
}

/** A card's open questions in parts, numbered from 1; none without a card. */
function openQuestionsOf(card: TaskCard | null): NowQuestion[] {
  return (card?.questions ?? [])
    .filter((q) => q.open)
    .map((q, i) => ({ n: i + 1, ...questionParts(q.text) }));
}

/** One card in full: the card, and the commits on its branch (or to its done file). */
export async function taskDetail(
  repoPath: string,
  snapshot: KitSnapshot,
  key: string,
): Promise<TaskDetail> {
  const item = taskItems(snapshot).find((i) => i.key === key);
  if (!item) throw new Error(`there is no card ${key} in this repo now`);

  if (item.source === "next-up")
    return {
      item,
      card: null,
      error: null,
      commits: [],
      openQuestions: [],
    };

  if (item.source === "done") {
    const path = key.slice("done:".length);
    const card = await readDoneCard(repoPath, path, snapshot.display);
    return {
      item,
      card,
      error: card ? null : `unreadable: ${path} isn't a card`,
      commits: await readCardCommits(repoPath, { path }, 50, snapshot.display),
      openQuestions: openQuestionsOf(card),
    };
  }

  const live = snapshot.cards.find((c) => `branch:${c.branch}` === key);
  if (!live) throw new Error(`there is no card ${key} in this repo now`);
  // A planned card has no branch yet: its commits are its file's.
  const ref = await cardRef(repoPath, live);
  const at =
    live.where === "planned" && live.file
      ? { path: live.file }
      : ref
        ? { ref }
        : null;
  return {
    item,
    card: live.card,
    openQuestions: openQuestionsOf(live.drafting ? null : live.card),
    error: live.card || live.drafting ? null : (live.error ?? "unreadable"),
    commits: at
      ? await readCardCommits(repoPath, at, 50, snapshot.display)
      : [],
  };
}
