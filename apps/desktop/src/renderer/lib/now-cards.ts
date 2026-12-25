import type {
  NeedsYouItem,
  NowRunning,
  NowState,
  TaskItem,
} from "../../shared/ipc";
import type { RunCard, RunView } from "../../shared/run";

// What Now puts in its four columns, and in what words. Pure, so a test can say
// where a card belongs without a window.

/** What a card's colour says: it needs you, it's running, it's next, it's done. */
export type Tone = "need" | "run" | "next" | "ok";

export interface NowCard {
  /** Stable across reads, so the card you picked stays picked. */
  key: string;
  id: string;
  /** Its title as a person would say it, without "feat:". */
  title: string;
  tone: Tone;
  /** A few words at the end of its row. */
  note: string;
  need: NeedsYouItem | null;
  /** Its line on the Cards tab; null for an item that is no card of its own. */
  task: TaskItem | null;
  run: RunCard | null;
  running: NowRunning | null;
}

export interface NowBoard {
  need: NowCard[];
  run: NowCard[];
  next: NowCard[];
  ok: NowCard[];
}

/** "feat(app)!: the export button" as "The export button". */
export function plainTitle(title: string): string {
  const said = title.replace(/^[a-z]+(\([^)]*\))?!?:\s+/, "").trim() || title;
  return (said.charAt(0).toUpperCase() + said.slice(1)).replaceAll("`", "");
}

const NEED_NOTE: Record<NeedsYouItem["kind"], string> = {
  approve: "Approve",
  question: "Question",
  held: "Held",
  "run-held": "Held",
  merge: "Merge",
  unreadable: "Can't be read",
};

/** The four steps a running card goes through, for its progress bar. */
export const STEPS = ["Build", "Checks", "Review", "Merge"] as const;

/** How many of the four steps a card has reached, or null outside a run. */
export function stepsReached(run: RunCard | null): number | null {
  switch (run?.step) {
    case "building":
      return 1;
    case "checks":
      return 2;
    case "review":
      return 3;
    case "merging":
      return 4;
    default:
      return null;
  }
}

function nextNote(task: TaskItem): string {
  const on = task.dependsOn.find((d) => !d.done);
  if (on) return `After ${on.id}`;
  if (task.run?.step === "held" || task.run?.step === "stopped")
    return task.run.label;
  if (task.column === "draft") return "Draft";
  if (task.column === "next") return "Idea";
  return task.column === "blocked" ? "Blocked" : "Ready";
}

/** A line of the backlog: nobody has made it a card yet. */
export const isIdea = (card: NowCard): boolean => card.task?.column === "next";

const NEXT_ORDER: TaskItem["column"][] = ["ready", "blocked", "draft", "next"];

/** Every card in the column it belongs to, each card once. */
export function boardOf(now: NowState, items: TaskItem[]): NowBoard {
  const taskOf = (n: NeedsYouItem) =>
    items.find((t) => t.key === `branch:${n.branch}`) ??
    items.find((t) => t.id === n.id && t.source !== "next-up") ??
    null;
  const seen = new Map<string, number>();
  const need = now.needsYou.map((n): NowCard => {
    const task = taskOf(n);
    const base = `need:${n.kind}:${n.branch ?? n.id}`;
    const times = seen.get(base) ?? 0;
    seen.set(base, times + 1);
    return {
      key: times === 0 ? base : `${base}:${times}`,
      id: n.id,
      title: plainTitle(n.title),
      tone: "need",
      note: n.answered ? "Resume" : NEED_NOTE[n.kind],
      need: n,
      task,
      run: task?.run ?? null,
      running: now.running.find((r) => r.branch === n.branch) ?? null,
    };
  });
  const asked = new Set(need.flatMap((c) => (c.task ? [c.task.key] : [])));
  const rest = items.filter((t) => !asked.has(t.key));
  const card = (tone: Tone, note: (t: TaskItem) => string) =>
    function toCard(t: TaskItem): NowCard {
      return {
        key: t.key,
        id: t.id,
        title: plainTitle(t.title),
        tone,
        note: note(t),
        need: null,
        task: t,
        run: t.run,
        running: now.running.find((r) => r.branch === t.branch) ?? null,
      };
    };
  const inColumn = (...columns: TaskItem["column"][]) =>
    rest.filter((t) => columns.includes(t.column));
  return {
    need,
    run: inColumn("progress", "pr").map(
      card("run", (t) =>
        t.column === "pr" ? "PR open" : (t.heldBy ?? "In progress"),
      ),
    ),
    next: NEXT_ORDER.flatMap((c) => inColumn(c)).map(card("next", nextNote)),
    ok: inColumn("done")
      .sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""))
      .map(card("ok", () => "")),
  };
}

/** The cards a run that has ended could carry on with; not one that landed since. */
export function leftOf(run: RunView | null, items: TaskItem[]): RunCard[] {
  if (!run || run.status === "running") return [];
  const landed = new Set(
    items.filter((t) => t.column === "done").map((t) => t.id),
  );
  return run.cards.filter(
    (c) =>
      !landed.has(c.id) &&
      (c.answer ||
        c.held?.resumes ||
        (!c.held && (c.step === "stopped" || c.step === "waiting"))),
  );
}

/** What a run could do now: carry the last one on, start the approved cards, or neither. */
export function canRun(
  run: RunView | null,
  items: TaskItem[],
): "resume" | "start" | null {
  if (run?.status === "running") return null;
  if (leftOf(run, items).length > 0) return "resume";
  // The runner builds the approved cards in cards/, which have no branch until then.
  return items.some((t) => t.column === "ready" && t.file !== null && !t.branch)
    ? "start"
    : null;
}

/** The first sentence that asks something is the headline; the rest explains it. */
export function headlineOf(ask: string): { headline: string; rest: string } {
  const text = ask.trim();
  const sentences = text.split(/(?<=[.?!])\s+(?=["'`(A-Z0-9])/);
  const asks = sentences.findIndex((s) => s.endsWith("?"));
  if (sentences.length < 2 || asks === -1) return { headline: text, rest: "" };
  return {
    headline: sentences[asks] ?? text,
    rest: sentences.filter((_, i) => i !== asks).join(" "),
  };
}

const SECTION: Record<string, string> = { cicd: "CI/CD", ux: "UX" };

/** A checklist section's name as a person would write it. */
export const sectionName = (name: string): string =>
  SECTION[name] ?? name.charAt(0).toUpperCase() + name.slice(1);
