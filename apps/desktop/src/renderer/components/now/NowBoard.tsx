import { Check } from "lucide-react";
import { type ReactNode, useState } from "react";

import {
  type NowBoard as Board,
  type NowCard,
  STEPS,
  stepsReached,
  type Tone,
} from "@/lib/now-cards";
import { span } from "@/lib/time";

import { CiBadge } from "../CiBadge";
import { useCiState } from "../CiLine";

// The four columns under the card on show: what needs you, what's running,
// what's next and what merged. Each row brings its card up; nothing here acts.

const SHOWN = 5;

const ROW: Record<Tone, string> = {
  need: "bg-need-tint hover:bg-need-tint/70",
  run: "bg-run-tint hover:bg-run-tint/70",
  next: "bg-next-tint hover:bg-next-tint/70",
  ok: "bg-ok-tint hover:bg-ok-tint/70",
};

/** The row on show has its strong colour; "next" has none, so it gets a line. */
const SHOWN_ROW: Record<Tone, string> = {
  need: "",
  run: "",
  next: "ring-1 ring-inset ring-input",
  ok: "",
};

/** A running card's step and how long it has been at it: "Review 4 min". */
function runNote(card: NowCard, now: number): string {
  const doing = card.run?.story?.at(-1);
  const step = stepsReached(card.run);
  if (step === null) return card.note;
  const word = doing?.mark === "now" ? doing.text : STEPS[step - 1];
  return doing?.at ? `${word} ${span(now - Date.parse(doing.at))}` : `${word}`;
}

function Pips({ step }: { step: number }) {
  return (
    <span aria-hidden className="ml-auto flex w-11 shrink-0 gap-1">
      {STEPS.map((name, i) => (
        <span
          key={name}
          className={`h-1.5 flex-1 rounded-full ${i < step ? "bg-run" : "bg-foreground/20"}`}
        />
      ))}
    </span>
  );
}

function Row({
  card,
  shown,
  now,
  onShow,
}: {
  card: NowCard;
  shown: boolean;
  now: number;
  onShow: () => void;
}) {
  const ci = useCiState();
  const step = card.tone === "run" ? stepsReached(card.run) : null;
  // The row is the list item, so its CI link sits beside its button, not in it.
  return (
    <li
      data-tone={shown ? card.tone : undefined}
      className={`flex h-[42px] items-center rounded-lg ${shown ? SHOWN_ROW[card.tone] : ROW[card.tone]}`}
    >
      <button
        type="button"
        onClick={onShow}
        aria-current={shown ? "true" : undefined}
        title={`${card.id} ${card.title}`}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-lg px-3.5 text-left text-[15px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {card.tone === "ok" && (
          <Check className="h-4 w-4 shrink-0" aria-hidden />
        )}
        <span className="sr-only">{card.id} </span>
        <span className="min-w-0 truncate font-semibold">{card.title}</span>
        {step !== null && <Pips step={step} />}
        {(step !== null || card.note) && (
          <span
            className={`shrink-0 whitespace-nowrap text-sm text-muted-foreground ${step === null ? "ml-auto" : "text-right"}`}
          >
            {card.tone === "run" ? runNote(card, now) : card.note}
          </span>
        )}
      </button>
      {card.tone === "run" && (
        <CiBadge
          branch={card.task?.branch ?? null}
          state={ci}
          className="-ml-1.5 mr-3.5"
        />
      )}
    </li>
  );
}

function Column({
  id,
  title,
  cards,
  empty,
  shownKey,
  now,
  onShow,
  onMore,
  children,
}: {
  id: string;
  title: string;
  cards: NowCard[];
  empty: string;
  shownKey: string | null;
  now: number;
  onShow: (card: NowCard) => void;
  /** Where the rest are, when it isn't here. */
  onMore?: () => void;
  children?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const rows = all ? cards : cards.slice(0, SHOWN);
  const more = cards.length - rows.length;
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h3 id={id} className="mx-0.5 mb-2.5 text-[17px] font-semibold">
        {title}{" "}
        <span className="font-normal text-muted-foreground">
          {cards.length}
        </span>
      </h3>
      {cards.length === 0 && (
        <p className="mx-0.5 py-2 text-sm text-muted-foreground">{empty}</p>
      )}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-[7px]">
        {rows.map((c) => (
          <Row
            key={c.key}
            card={c}
            shown={c.key === shownKey}
            now={now}
            onShow={() => onShow(c)}
          />
        ))}
      </ul>
      {(more > 0 || (all && cards.length > SHOWN)) && (
        <button
          type="button"
          onClick={onMore ?? (() => setAll((a) => !a))}
          className="mt-1.5 h-8 rounded-md px-3.5 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          {more > 0 ? `${more} more` : "Show fewer"}
          <span className="sr-only"> in {title}</span>
        </button>
      )}
      {children}
    </section>
  );
}

export function NowBoard({
  board,
  shownKey,
  now,
  onShow,
  onOpenHistory,
  underNeed,
  underRun,
}: {
  board: Board;
  shownKey: string | null;
  now: number;
  onShow: (card: NowCard) => void;
  onOpenHistory: () => void;
  /** Under the Needs you rows: copying every question. */
  underNeed: ReactNode;
  /** Under the Running rows: how the run itself stands. */
  underRun: ReactNode;
}) {
  const shared = { shownKey, now, onShow };
  return (
    <div className="grid gap-x-5 gap-y-6 md:grid-cols-2 lg:grid-cols-[1.35fr_1.25fr_1fr_1fr]">
      <Column
        {...shared}
        id="now-need"
        title="Needs you"
        cards={board.need}
        empty="Questions and pull requests wait here."
      >
        {underNeed}
      </Column>
      <Column
        {...shared}
        id="now-run"
        title="Running"
        cards={board.run}
        empty="No card is being built."
      >
        {underRun}
      </Column>
      <Column
        {...shared}
        id="now-next"
        title="Next"
        cards={board.next}
        empty="Nothing is planned."
      />
      <Column
        {...shared}
        id="now-merged"
        title="Merged"
        cards={board.ok}
        empty="Nothing has merged yet."
        onMore={onOpenHistory}
      />
    </div>
  );
}
