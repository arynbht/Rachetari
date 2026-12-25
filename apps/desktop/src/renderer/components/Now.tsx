import {
  type ReactNode,
  type Ref,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import {
  boardOf,
  canRun,
  isIdea,
  leftOf,
  type NowCard,
  type Tone,
} from "@/lib/now-cards";
import { useNow } from "@/lib/time";
import { useNowState, useTasksState } from "@/lib/use-repo-state";

import type { NowQuestionGroup, NowState, TaskItem } from "../../shared/ipc";
import { openQuestionsText } from "../../shared/open-questions";
import { DisplayBranchLine } from "./DisplayBranch";
import { Frame } from "./now/Frame";
import { HealthBar } from "./now/HealthBar";
import { NowBoard } from "./now/NowBoard";
import { PlanTop } from "./now/PlanTop";
import { StopRun } from "./now/RunButtons";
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

/** Cards waiting to be built, and the backlog's ideas, which are not cards yet. */
function whatsNext(next: NowCard[]): string {
  const ideas = next.filter(isIdea).length;
  const cards = next.length - ideas;
  const backlog = `the backlog has ${ideas} ${ideas === 1 ? "idea" : "ideas"}`;
  if (cards === 0) return ideas > 0 ? `T${backlog.slice(1)}.` : "";
  const waiting = some(cards, ["next", "next"]);
  return ideas > 0 ? `${waiting}, and ${backlog}.` : `${waiting}.`;
}

/** The top when nothing waits on you, or there's nothing here yet. */
function Clear({
  state,
  running,
  next,
  left,
  headingRef,
  actions,
}: {
  state: NowState;
  running: number;
  next: NowCard[];
  /** Cards the last run ended without. */
  left: number;
  headingRef: Ref<HTMLHeadingElement>;
  actions: ReactNode;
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
    <Frame
      about=""
      headline={
        left > 0
          ? `The run ended with ${left} ${left === 1 ? "card" : "cards"} left.`
          : "Nothing needs you."
      }
      headingRef={headingRef}
      actions={actions}
    >
      {left > 0 && state.run?.stopReason && (
        <p>It stopped: {state.run.stopReason}.</p>
      )}
      <p>
        {running > 0
          ? `${some(running, ["running", "running"])}. `
          : "No card is running. "}
        {whatsNext(next)}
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
  heading: RefObject<HTMLHeadingElement>,
  focus: { id: string; seq: number } | null,
  need: NowCard[],
  shown: NowCard | null,
  pick: (card: Picked) => void,
) {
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

/** Whether a plan is at the top, and whether it carries the last run on. */
type Plan = { resume: boolean } | null;

/** The plan at the top. The headline takes the focus as it comes and goes. */
function usePlanUp(heading: RefObject<HTMLHeadingElement>) {
  const [plan, setPlan] = useState<Plan>(null);
  const moved = useRef(false);
  const show = useCallback((next: Plan) => {
    moved.current = true;
    setPlan(next);
  }, []);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    heading.current?.focus();
  }, [plan, heading]);
  /** Another card is picked instead, so the focus stays where it is. */
  const drop = useCallback(() => setPlan(null), []);
  return { plan, show, drop };
}

/** What a run could do next, and how many cards the last one ended without. */
function runLeft(state: NowState | null, items: TaskItem[]) {
  const run = state?.run ?? null;
  return { can: canRun(run, items), left: leftOf(run, items).length };
}

/** The top's colour. A plan, or a run with cards left, waits for your yes. */
function toneOf(
  state: NowState | null,
  ready: boolean,
  planUp: boolean,
  shown: NowCard | null,
  can: ReturnType<typeof canRun>,
): Tone {
  if (planUp) return "need";
  if (shown) return shown.tone;
  if (can === "resume") return "need";
  return ready && state?.cardCount !== 0 ? "ok" : "next";
}

/** Brings the plan up: the one step before anything can start. */
function RunButton({
  can,
  big = false,
  onPlan,
}: {
  can: ReturnType<typeof canRun>;
  big?: boolean;
  onPlan: (plan: Plan) => void;
}) {
  if (!can) return null;
  return (
    <Button
      size={big ? "lg" : "sm"}
      variant={big ? "default" : "secondary"}
      onClick={() => onPlan({ resume: can === "resume" })}
    >
      {can === "resume" ? "Resume the run" : "Start a run"}
    </Button>
  );
}

/** The board, with how the run stands and the way to start or carry one on. */
function BoardOf({
  state,
  board,
  shown,
  now,
  can,
  onShow,
  onPlan,
  onOpenHistory,
}: {
  state: NowState | null;
  board: ReturnType<typeof boardOf>;
  shown: NowCard | null;
  now: number;
  can: ReturnType<typeof canRun>;
  onShow: (card: NowCard) => void;
  onPlan: (plan: Plan) => void;
  onOpenHistory: () => void;
}) {
  const run = state?.run ?? null;
  // Beside a card on show; with none, the button is at the top.
  const button = shown && <RunButton can={can} onPlan={onPlan} />;
  return (
    <NowBoard
      board={board}
      shownKey={shown?.key ?? null}
      now={now}
      onShow={onShow}
      onOpenHistory={onOpenHistory}
      underNeed={<CopyQuestions groups={state?.questions ?? []} />}
      underRun={
        run && (
          <RunLine run={run} now={now}>
            {run.status === "running" ? (
              <StopRun repoPath={state?.repoPath ?? ""} />
            ) : (
              can === "resume" && <div className="pt-1">{button}</div>
            )}
          </RunLine>
        )
      }
      underNext={can === "start" && <div className="mt-2.5">{button}</div>}
    />
  );
}

const EMPTY = { need: [], run: [], next: [], ok: [] };

/** The card on show, or that nothing needs you. */
function Top({
  state,
  shown,
  first,
  board,
  now,
  heading,
  pick,
  onOpenTask,
  onPlan,
  can,
  left,
}: {
  state: NowState;
  shown: NowCard | null;
  first: NowCard | null;
  board: ReturnType<typeof boardOf>;
  now: number;
  heading: RefObject<HTMLHeadingElement>;
  pick: (card: Picked | null) => void;
  onOpenTask: (id: string) => void;
  onPlan: (plan: Plan) => void;
  can: ReturnType<typeof canRun>;
  left: number;
}) {
  if (!shown)
    return (
      <Clear
        state={state}
        running={board.run.length}
        next={board.next}
        left={left}
        headingRef={heading}
        actions={can && <RunButton big can={can} onPlan={onPlan} />}
      />
    );
  return (
    // key starts a newly shown card afresh, at its first question.
    <TopCard
      key={shown.key}
      repoPath={state.repoPath}
      card={shown}
      now={now}
      {...askedOf(state, shown)}
      headingRef={heading}
      runGoing={state.run?.status === "running"}
      onStay={() => pick(shown)}
      onResume={() => onPlan({ resume: true })}
      more={
        <More
          shown={shown}
          first={first}
          onOpenTask={onOpenTask}
          onBack={() => pick(null)}
        />
      }
    />
  );
}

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
  const heading = useRef<HTMLHeadingElement>(null);
  const { plan, show: showPlan, drop } = usePlanUp(heading);
  const bring = useCallback(
    (card: Picked) => {
      drop();
      pick(card);
    },
    [drop, pick],
  );
  useFocus(heading, focus, board.need, plan ? null : shown, bring);
  const now = useNow(ready);
  const { can, left } = runLeft(state, tasks?.items ?? []);

  const tone = toneOf(state, ready, Boolean(plan), shown, can);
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
        {ready && state && plan ? (
          <PlanTop
            // key reads the other plan afresh.
            key={String(plan.resume)}
            repoPath={repoPath}
            resume={plan.resume}
            headingRef={heading}
            onClose={() => showPlan(null)}
          />
        ) : ready && state ? (
          <Top
            state={state}
            shown={shown}
            first={first}
            board={board}
            now={now}
            heading={heading}
            pick={pick}
            onOpenTask={onOpenTask}
            onPlan={showPlan}
            can={can}
            left={left}
          />
        ) : (
          !problem && <Frame about="" headline="Reading the cards…" />
        )}
      </section>
      {/* The top keeps its height and the board scrolls, so what the card asks
          and the checklist's areas are both always in sight. */}
      <div data-tone={tone} className="flex min-h-[19rem] flex-1 flex-col">
        <div className="tone-page flex min-h-0 flex-1 flex-col rounded-t-xl">
          <div className="min-h-0 flex-1 overflow-y-auto px-9 pb-4 pt-5">
            {problem && <Problem>{problem}</Problem>}
            <BoardOf
              state={state}
              board={board}
              shown={plan ? null : shown}
              now={now}
              can={plan ? null : can}
              onShow={bring}
              onPlan={showPlan}
              onOpenHistory={onOpenHistory}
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
