// The runner's live state: .rachetari/run.json (each card's step and outcome)
// and .rachetari/events.ndjson (what happened, and when). The runner may be
// writing either as it's read, and an older runner may have written them, so
// everything here takes what it can read and leaves the rest.
import { open, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  parseRunState,
  readAnswers,
  RETRIED_ON_RESUME,
} from "@arynbht/rachetari-runner";
import { z } from "zod";

import type { RunCard, RunMoment, RunStep, RunView } from "../../shared/run";
import { parseCard } from "./parse";

const text = z.string().optional().catch(undefined);
const number = z.number().optional().catch(undefined);

const RunFile = z.object({
  v: z.literal(1),
  runId: z.string(),
  startedAt: number,
  status: text,
  stopReason: text,
  stopDetail: text,
  usage: z
    .object({ cards: number, reviewableLines: number })
    .optional()
    .catch(undefined),
  cards: z.array(z.unknown()),
});

const CardEntry = z.object({
  card: z.object({
    cardId: z.string(),
    cardText: text,
    dependsOn: z.array(z.string()).catch([]),
  }),
  status: text,
  step: text,
  outcome: z
    .object({ kind: z.string(), url: text, reason: text, detail: text })
    .optional()
    .catch(undefined),
  costUsd: number,
});
type CardEntry = z.infer<typeof CardEntry>;

const Event = z.object({
  t: text,
  run: z.string(),
  type: z.string(),
  cardId: text,
  role: text,
  kind: text,
  costUsd: number,
  ok: z.boolean().optional().catch(undefined),
  approved: z.boolean().optional().catch(undefined),
  failed: z.array(z.string()).optional().catch(undefined),
  reason: text,
  detail: text,
});
type Event = z.infer<typeof Event>;

/** How much of the end of events.ndjson is read: some 2000 events. */
const TAIL_BYTES = 512 * 1024;

async function tailOf(path: string): Promise<string> {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const buffer = Buffer.alloc(Math.min(size, TAIL_BYTES));
    const { bytesRead } = await file.read(
      buffer,
      0,
      buffer.length,
      size - buffer.length,
    );
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await file.close();
  }
}

function json(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch {
    return undefined;
  }
}

/** This run's events, oldest first; a line cut short is skipped. */
function eventsOf(ndjson: string, runId: string): Event[] {
  return ndjson.split("\n").flatMap((line) => {
    if (!line.includes(runId)) return [];
    const event = Event.safeParse(json(line));
    return event.success && event.data.run === runId ? [event.data] : [];
  });
}

const firstLine = (s: string | undefined) => (s ?? "").split("\n")[0] ?? "";
const words = (code: string) => code.replaceAll("-", " ");
const usd = (n: number | undefined) =>
  n === undefined ? "" : ` ($${n.toFixed(2)})`;

function eventText(e: Event): string {
  switch (e.type) {
    case "card-started":
      return "started";
    case "agent-started":
      return `${e.role ?? "agent"} started`;
    case "agent-finished":
      return `${e.role ?? "agent"} ${
        e.kind === undefined || e.kind === "ok" ? "finished" : words(e.kind)
      }${usd(e.costUsd)}`;
    case "check-finished":
      return e.ok
        ? "checks passed"
        : `checks failed${e.failed?.length ? `: ${e.failed.join(", ")}` : ""}`;
    case "verdict":
      return e.approved ? "review approved" : "review asked for changes";
    case "held":
      return `held, ${words(e.reason ?? "no reason given")}`;
    case "pr-opened":
      return "PR opened";
    case "question":
    case "note":
    case "usage-warning":
      return `${words(e.type)}: ${firstLine(e.detail)}`;
    default:
      return words(e.type);
  }
}

/** An event as one line of a card's story, or null when it adds nothing to it. */
function moment(e: Event, again: boolean): RunMoment | null {
  const at = e.t ?? null;
  const ok = (text: string): RunMoment => ({ text, at, mark: "ok" });
  const bad = (text: string): RunMoment => ({ text, at, mark: "bad" });
  switch (e.type) {
    case "agent-finished":
      if (e.kind !== undefined && e.kind !== "ok")
        return bad(`The ${e.role ?? "agent"} stopped: ${words(e.kind)}`);
      return e.role === "builder" ? ok(again ? "Fixed" : "Built") : null;
    case "check-finished":
      return e.ok
        ? ok("Checks passed")
        : bad(
            `Checks failed${e.failed?.length ? `: ${e.failed.join(", ")}` : ""}`,
          );
    case "verdict":
      return e.approved
        ? ok("Review approved")
        : bad("Review asked for changes");
    case "held":
      return bad(`Held: ${words(e.reason ?? "no reason given")}`);
    case "merged":
      return ok("Merged");
    case "pr-opened":
      return ok("Pull request opened");
    default:
      return null;
  }
}

const DOING: Partial<Record<RunStep, string>> = {
  building: "Building",
  checks: "Checking",
  review: "Reviewing",
  merging: "Merging",
};

/** How many lines a card's story keeps: a card fixed twice fits. */
const STORY_LINES = 7;

/** A card's events since it last started, and what's happening to it now. */
function storyOf(events: Event[], step: RunStep, label: string): RunMoment[] {
  const from = events.findLastIndex((e) => e.type === "card-started");
  const mine = events.slice(Math.max(0, from));
  let again = false;
  const story = mine.flatMap((e) => {
    const m = moment(e, again);
    if (m?.mark === "bad") again = true;
    return m ? [m] : [];
  });
  const doing = label === "Fixing" ? "Fixing" : DOING[step];
  const since = mine.findLast((e) => e.type === "agent-started")?.t;
  if (doing)
    story.push({
      text: doing,
      at: (step === "checks" ? mine.at(-1)?.t : since) ?? null,
      mark: "now",
    });
  return story.slice(-STORY_LINES);
}

type Stand = [step: RunStep, label: string];

/** Where a card being worked on stands, from its events since it last started. */
function standOf(events: Event[], step: string | undefined): Stand {
  let at: Stand = ["building", "Running"];
  let fixing = false;
  for (const e of events)
    switch (e.type) {
      case "card-started":
        fixing = false;
        at = ["building", "Starting"];
        break;
      case "agent-started":
        at =
          e.role === "reviewer"
            ? ["review", "In review"]
            : ["building", fixing ? "Fixing" : "Building"];
        break;
      case "agent-finished":
        if (e.role === "builder") at = ["checks", "Checks running"];
        break;
      case "check-finished":
        if (!e.ok) {
          fixing = true;
          at = ["checks", "Checks failed"];
        } else if (at[0] !== "merging") at = ["checks", "Checks passed"];
        break;
      case "verdict":
        fixing = !e.approved;
        at = e.approved
          ? ["merging", "Approved, delivering"]
          : ["review", "Changes asked for"];
        break;
      case "held":
        at = ["building", "Retrying"];
        break;
    }
  return step === "pre-checked" && (at[0] === "checks" || at[0] === "building")
    ? ["checks", "Checked, waiting for review"]
    : at;
}

function outcomeStand(o: NonNullable<CardEntry["outcome"]>): Stand {
  switch (o.kind) {
    case "merged":
      return ["merged", "Merged"];
    case "pr-opened":
      return ["pr", "PR open"];
    case "held":
      return o.reason === "parent-held"
        ? ["held", "Not started"]
        : ["held", "Held"];
    case "stopped":
      return ["stopped", "Stopped"];
    default:
      return ["done", "Done"];
  }
}

/** A card's outcome once it has one, else where it stands. */
function standNow(
  { outcome, status, step, card }: CardEntry,
  events: Event[],
  unfinished: ReadonlySet<string>,
  ended: boolean,
): Stand {
  if (outcome) return outcomeStand(outcome);
  if (status === "running") {
    const at = standOf(events, step);
    return ended ? ["stopped", `Stopped: ${at[1].toLowerCase()}`] : at;
  }
  if (status === "done") return ["done", "Done"];
  const on = card.dependsOn.filter((d) => unfinished.has(d));
  return [
    "waiting",
    on.length > 0 ? `Waiting for ${on.join(", ")}` : "Waiting",
  ];
}

function cardOf(
  entry: CardEntry,
  events: Event[],
  unfinished: ReadonlySet<string>,
  ended: boolean,
): RunCard {
  const { cardId: id, cardText, dependsOn } = entry.card;
  const mine = events.filter((e) => e.cardId === id);
  const o = entry.outcome;
  const [step, label] = standNow(entry, mine, unfinished, ended);
  const spent = mine.reduce((n, e) => n + (e.costUsd ?? 0), 0);
  // On a resumed run, a card waiting again still has its old hold's events.
  const last = step === "waiting" ? undefined : mine.at(-1);
  return {
    id,
    title: (cardText && parseCard(cardText)?.title) || id,
    step,
    label,
    held:
      o && (step === "held" || step === "stopped")
        ? {
            reason: o.reason ?? "unknown",
            detail: o.detail ?? "",
            ...((o.reason === "usage-limit" ||
              RETRIED_ON_RESUME.has(o.reason ?? "")) && { resumes: true }),
          }
        : null,
    dependsOn,
    prUrl: o?.url ?? null,
    // run.json has the cost only once the card settles; the events have it as
    // each agent ends, but only as far back as the tail goes.
    costUsd: Math.max(spent, entry.costUsd ?? 0) || null,
    last: last ? { at: last.t ?? null, text: eventText(last) } : null,
    story: step === "waiting" ? [] : storyOf(mine, step, label),
  };
}

/** The owner's answers in questions.md, by card; none when either file is unusable. */
function answersOf(run: string, questions: string): Map<string, string> {
  const state = parseRunState(run);
  try {
    return state ? readAnswers(questions, state) : new Map();
  } catch {
    return new Map();
  }
}

/** A held builder's question that has its answer says so, until the run is resumed. */
function withAnswer(card: RunCard, answers: Map<string, string>): RunCard {
  const answer = answers.get(card.id);
  return answer && card.held?.reason === "builder-question"
    ? { ...card, answer, label: "Answered" }
    : card;
}

/**
 * The run the two files describe; null when run.json isn't one we know. `gone` is a
 * run that never said it ended and has no process left: it's shown as stopped.
 */
export function parseRun(
  run: unknown,
  ndjson: string,
  gone = false,
): RunView | null {
  const file = RunFile.safeParse(run);
  if (!file.success) return null;
  const { runId, startedAt, status, stopReason, stopDetail, usage } = file.data;
  const events = eventsOf(ndjson, runId);
  const entries = file.data.cards.flatMap((c) => {
    const entry = CardEntry.safeParse(c);
    return entry.success ? [entry.data] : [];
  });
  const unfinished = new Set(
    entries.filter((c) => c.status !== "done").map((c) => c.card.cardId),
  );
  const lost = gone && status === "running";
  const ended = lost || status === "stopped" || status === "complete";
  const cards = entries.map((c) => cardOf(c, events, unfinished, ended));
  return {
    runId,
    status: lost ? "stopped" : (status ?? "unknown"),
    stopReason: lost
      ? "its process ended before it finished"
      : stopReason
        ? [words(stopReason), stopDetail].filter(Boolean).join(": ")
        : null,
    startedAt:
      startedAt === undefined ? null : new Date(startedAt).toISOString(),
    lastEventAt: events.at(-1)?.t ?? null,
    delivered: usage?.cards ?? 0,
    lines: usage?.reviewableLines ?? 0,
    costUsd: cards.reduce((n, c) => n + (c.costUsd ?? 0), 0),
    cards,
  };
}

/** Whether the run last heard at that time still has a process. */
export type RunAlive = (
  repo: string,
  heardAt: string | null,
) => Promise<boolean>;

/**
 * The repo's current or last run, or null when it has none. A run.json that
 * can't be read or parsed just now gives `last` back, so a run on show doesn't
 * vanish for one read.
 */
export async function readRun(
  repo: string,
  last: RunView | null = null,
  alive?: RunAlive,
): Promise<RunView | null> {
  const dir = join(repo, ".rachetari");
  let source: string;
  try {
    source = await readFile(join(dir, "run.json"), "utf8");
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : last;
  }
  const run = json(source);
  if (run === undefined) return last;
  const [events, questions] = await Promise.all([
    tailOf(join(dir, "events.ndjson")).catch(() => ""),
    readFile(join(dir, "questions.md"), "utf8").catch(() => ""),
  ]);
  let view = parseRun(run, events);
  if (
    alive &&
    view?.status === "running" &&
    !(await alive(repo, view.lastEventAt ?? view.startedAt))
  )
    view = parseRun(run, events, true);
  if (!view || !questions) return view;
  const answers = answersOf(source, questions);
  return { ...view, cards: view.cards.map((c) => withAnswer(c, answers)) };
}
