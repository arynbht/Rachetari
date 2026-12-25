import type {
  ChecklistView,
  HistoryView,
  HomeRepo,
  MapView,
  TaskItem,
} from "../../shared/ipc";
import type { Tone } from "./now-cards";

// The colour and the sentence each screen opens on, and the colour of a card
// wherever it's listed. Pure, so a test can say what a repo in some state shows.

/** What the top of a screen says. */
export interface Says {
  tone: Tone;
  headline: string;
}

/** A row in the colour of its state. */
export const TINT: Record<Tone, string> = {
  need: "bg-need-tint hover:bg-need-tint/70",
  run: "bg-run-tint hover:bg-run-tint/70",
  next: "bg-next-tint hover:bg-next-tint/70",
  ok: "bg-ok-tint hover:bg-ok-tint/70",
};

/** The same, for what isn't clicked as a whole. */
export const FILL: Record<Tone, string> = {
  need: "bg-need-tint",
  run: "bg-run-tint",
  next: "bg-next-tint",
  ok: "bg-ok-tint",
};

const cards = (n: number, verb: [one: string, many: string]) =>
  `${n} ${n === 1 ? `card ${verb[0]}` : `cards ${verb[1]}`}`;

/** A card's colour: what it needs first, else where it stands. */
export function itemTone(item: TaskItem): Tone {
  if (item.needs.length > 0) return "need";
  if (item.column === "progress" || item.column === "pr") return "run";
  return item.column === "done" ? "ok" : "next";
}

export function cardsSay(items: TaskItem[] | null): Says {
  if (items === null) return { tone: "next", headline: "Reading the cards." };
  if (items.length === 0) return { tone: "next", headline: "No cards yet." };
  const of = (tone: Tone) => items.filter((t) => itemTone(t) === tone).length;
  if (of("need") > 0)
    return {
      tone: "need",
      headline: `${cards(of("need"), ["needs", "need"])} you.`,
    };
  if (of("run") > 0)
    return {
      tone: "run",
      headline: `${cards(of("run"), ["is", "are"])} running.`,
    };
  return { tone: "ok", headline: "Nothing needs you." };
}

export function healthSays(view: ChecklistView | null): Says {
  if (!view) return { tone: "next", headline: "Reading the checklist." };
  const lines = view.groups.flatMap((g) => g.lines);
  if (lines.length === 0)
    return { tone: "next", headline: "No checklist yet." };
  const n = (status: (typeof lines)[number]["status"]) =>
    lines.filter((l) => l.status === status).length;
  const fail = n("fail");
  const unchecked = n("unchecked");
  const fails = `${fail} ${fail === 1 ? "check fails" : "checks fail"}`;
  const is = unchecked === 1 ? "is" : "are";
  if (fail > 0 && unchecked > 0)
    return {
      tone: "need",
      headline: `${fails} and ${unchecked} ${is} unchecked.`,
    };
  if (fail > 0) return { tone: "need", headline: `${fails}.` };
  if (unchecked > 0)
    return {
      tone: "need",
      headline: `${unchecked} ${unchecked === 1 ? "check" : "checks"} ${is} still unchecked.`,
    };
  return { tone: "ok", headline: "Every check passes." };
}

export function historySays(data: HistoryView | null): Says {
  if (!data) return { tone: "next", headline: "Reading the history." };
  if (data.done.length === 0)
    return { tone: "next", headline: "Nothing has finished yet." };
  return {
    tone: "ok",
    headline: `${cards(data.done.length, ["has", "have"])} finished.`,
  };
}

export function mapSays(view: MapView | null): Says {
  if (!view) return { tone: "next", headline: "Looking for the map." };
  return view.url === null
    ? { tone: "next", headline: "No map yet." }
    : { tone: "ok", headline: "The map is drawn." };
}

/** A repo in the list: what waits there, else whether anything runs. */
export function repoTone({ now }: HomeRepo): Tone {
  if (!now.ready) return "next";
  if (now.needsYou.length > 0) return "need";
  if (now.running.length > 0) return "run";
  return now.cards.length > 0 || now.health.hasBacklog ? "ok" : "next";
}

export function homeSays(repos: HomeRepo[] | null, registered: number): Says {
  if (registered === 0) return { tone: "next", headline: "No repos yet." };
  if (!repos) return { tone: "next", headline: "Reading the repos." };
  const waiting = repos.reduce((n, r) => n + r.now.needsYou.length, 0);
  const unread = repos.filter((r) => r.now.error).length;
  const running = repos.reduce((n, r) => n + r.now.running.length, 0);
  if (waiting > 0)
    return {
      tone: "need",
      headline: `${waiting} ${waiting === 1 ? "thing needs" : "things need"} you.`,
    };
  if (unread > 0)
    return {
      tone: "need",
      headline: `${unread} ${unread === 1 ? "repo" : "repos"} can't be read.`,
    };
  if (running > 0)
    return {
      tone: "run",
      headline: `${cards(running, ["is", "are"])} running.`,
    };
  return repos.some((r) => repoTone(r) === "ok")
    ? { tone: "ok", headline: "Nothing needs you." }
    : { tone: "next", headline: "Nothing has started yet." };
}
