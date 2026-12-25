import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import { boardOf, type NowCard, type Tone } from "@/lib/now-cards";
import { useNow } from "@/lib/time";
import { useNowState, useTasksState } from "@/lib/use-repo-state";

import type { NowQuestionGroup, NowState } from "../../shared/ipc";
import { openQuestionsText } from "../../shared/open-questions";
import { DisplayBranchLine } from "./DisplayBranch";
import { Frame } from "./now/Frame";
import { HealthBar } from "./now/HealthBar";
import { NowBoard } from "./now/NowBoard";
import { TopCard } from "./now/TopCard";
import { RunLine } from "./RunPanel";

// Now: one card at the top, in the colour of what it needs, and every card on
// the board under it. It opens on whatever waits on you first and says so when
// nothing does. All of it is main's reading of the repo's kit files; the only
// writes are an approval and an answer: one that's committed to a card is shown
// as a diff first, and one to a builder goes into the run's own questions.md.

const NUMBER = "No One Two Three Four Five Six Seven Eight Nine Ten".split(" ");
const some = (n: number, verb: [one: string, many: string]) =>
  `${NUMBER[n] ?? n} ${n === 1 ? `card is ${verb[0]}` : `cards are ${verb[1]}`}`;

/** The top when nothing waits on you, or there's nothing here yet. */
function Clear({
  state,
  running,
  next,
}: {
  state: NowState;
  running: number;
  next: number;
}) {
  if (state.cardCount === 0 && !state.run)
    return (
      <Frame about="" headline="No cards yet.">
        <p>
          Run <code>/setup</code> once in Claude Code, then start one with{" "}
          <code>/card</code>.
        </p>
      </Frame>
    );
  return (
    <Frame about="" headline="Nothing needs you.">
      <p>
        {running > 0
          ? `${some(running, ["running", "running"])}. `
          : "No card is running. "}
        {next > 0 && `${some(next, ["next", "next"])}.`}
      </p>
    </Frame>
  );
}

/** Every open question on the clipboard, in docs/open-questions.md's format. */
function CopyQuestions({ groups }: { groups: NowQuestionGroup[] }) {
  const [said, setSaid] = useState("");
  const clear = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(clear.current), []);
  if (groups.length === 0) return null;
  const copy = async () => {
    window.clearTimeout(clear.current);
    try {
      await navigator.clipboard.writeText(openQuestionsText(groups));
      setSaid("Copied");
      clear.current = window.setTimeout(() => setSaid(""), 4000);
    } catch (err) {
      setSaid(`Couldn't copy: ${errorMessage(err)}`);
    }
  };
  return (
    <div className="mt-2 flex items-center gap-2">
      <Button size="sm" variant="ghost" onClick={() => void copy()}>
        Copy all questions
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        {said}
      </span>
    </div>
  );
}

type Picked = Pick<NowCard, "key" | "id">;

/** The card at the top: the one picked, else the first that needs you. */
function useShown(cards: NowCard[], first: NowCard | null) {
  const [picked, setPicked] = useState<Picked | null>(null);
  // By its id too: a card you answered moves to another column and stays up.
  const shown =
    cards.find((c) => c.key === picked?.key) ??
    cards.find((c) => c.id === picked?.id) ??
    first;
  return { shown, pick: setPicked };
}

/** Brings a clicked notification's card up, once the board has it. */
function useFocus(
  focus: { id: string; seq: number } | null,
  need: NowCard[],
  shown: NowCard | null,
  pick: (card: Picked) => void,
) {
  const heading = useRef<HTMLHeadingElement>(null);
  const done = useRef(0);
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || focus.seq === done.current) return;
    const card = need.find((c) => c.id === focus.id);
    if (!card) return;
    done.current = focus.seq;
    wanted.current = card.key;
    pick(card);
  }, [focus, need, pick]);
  // Once the card itself is drawn: a frame's wait can come before it, and the
  // focus then goes with the heading it replaces.
  useEffect(() => {
    if (!wanted.current || shown?.key !== wanted.current) return;
    wanted.current = null;
    heading.current?.focus();
  });
  return heading;
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="mb-5 rounded-lg bg-bad/10 px-3.5 py-2.5 text-sm text-bad"
    >
      {children}
    </p>
  );
}

/** A card's open questions, and who holds the card. */
function askedOf(state: NowState, shown: NowCard) {
  const branch = shown.need?.branch ?? shown.task?.branch ?? null;
  const on = <T extends { id: string; branch: string }>(list: T[]) =>
    list.find((x) => x.branch === branch && x.id === shown.id) ?? null;
  return {
    group: on(state.questions),
    heldBy: on(state.cards)?.heldBy ?? null,
  };
}

/** The last buttons in a card's row: its record, and the way back. */
function More({
  shown,
  first,
  onOpenTask,
  onBack,
}: {
  shown: NowCard;
  first: NowCard | null;
  onOpenTask: (id: string) => void;
  onBack: () => void;
}) {
  return (
    <>
      {shown.need?.kind !== "unreadable" && shown.task && (
        <Button
          size="lg"
          variant="secondary"
          onClick={() => onOpenTask(shown.id)}
        >
          Open the card
        </Button>
      )}
      {shown.key !== first?.key && (
        <Button size="lg" variant="ghost" onClick={onBack}>
          {first ? `Back to ${first.title}` : "Back"}
        </Button>
      )}
    </>
  );
}

const EMPTY = { need: [], run: [], next: [], ok: [] };

export function Now({
  repoPath,
  focus,
  onOpenTask,
  onOpenHealth,
  onOpenHistory,
  onTone,
}: {
  repoPath: string;
  /** An item to bring up (a clicked notification); `seq` repeats it. */
  focus: { id: string; seq: number } | null;
  onOpenTask: (id: string) => void;
  onOpenHealth: (area: string | null) => void;
  onOpenHistory: () => void;
  /** The colour the top has now, for the header above it. */
  onTone: (tone: Tone) => void;
}) {
  const { state, error } = useNowState(repoPath);
  const { state: tasks } = useTasksState(repoPath);
  const ready = Boolean(state?.ready && tasks?.ready);
  const board = useMemo(
    () => (state && tasks && ready ? boardOf(state, tasks.items) : EMPTY),
    [state, tasks, ready],
  );
  const all = useMemo(() => Object.values(board).flat(), [board]);
  const first = board.need[0] ?? null;
  const { shown, pick } = useShown(all, first);
  const heading = useFocus(focus, board.need, shown, pick);
  const now = useNow(ready);

  const quiet = ready && state?.cardCount !== 0 ? "ok" : "next";
  const tone: Tone = shown?.tone ?? quiet;
  useEffect(() => onTone(tone), [onTone, tone]);

  const problem = error ?? state?.error;
  return (
    <div className="flex h-full flex-col">
      <h2 className="sr-only">Now</h2>
      <section
        aria-label="The card on show"
        data-tone={tone}
        className="min-h-[14.5rem] shrink-0 overflow-hidden px-9 pt-3.5"
      >
        {!ready || !state ? (
          !problem && <Frame about="" headline="Reading the cards…" />
        ) : shown ? (
          // key starts a newly shown card afresh, at its first question.
          <TopCard
            key={shown.key}
            repoPath={repoPath}
            card={shown}
            now={now}
            {...askedOf(state, shown)}
            headingRef={heading}
            runGoing={state.run?.status === "running"}
            onStay={() => pick(shown)}
            more={
              <More
                shown={shown}
                first={first}
                onOpenTask={onOpenTask}
                onBack={() => pick(null)}
              />
            }
          />
        ) : (
          <Clear
            state={state}
            running={board.run.length}
            next={board.next.length}
          />
        )}
      </section>
      {/* The top keeps its height and the board scrolls, so what the card asks
          and the checklist's areas are both always in sight. */}
      <div data-tone={tone} className="flex min-h-[19rem] flex-1 flex-col">
        <div className="tone-page flex min-h-0 flex-1 flex-col rounded-t-xl">
          <div className="min-h-0 flex-1 overflow-y-auto px-9 pb-4 pt-5">
            {problem && <Problem>{problem}</Problem>}
            <NowBoard
              board={board}
              shownKey={shown?.key ?? null}
              now={now}
              onShow={pick}
              onOpenHistory={onOpenHistory}
              underNeed={<CopyQuestions groups={state?.questions ?? []} />}
              underRun={state?.run && <RunLine run={state.run} now={now} />}
            />
            <div className="mt-4">
              <DisplayBranchLine display={state?.display} />
            </div>
          </div>
          {ready && state && (
            <HealthBar health={state.health} onOpen={onOpenHealth} />
          )}
        </div>
      </div>
    </div>
  );
}
