import { TriangleAlert } from "lucide-react";
import { type Ref, useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import { plainTitle } from "@/lib/now-cards";

import type { PlannedRunCard, RunPlan } from "../../../shared/run-start";
import { Inline } from "../Inline";
import { Frame } from "./Frame";

// The plan for a run, at the top of Now. The first click only brings this up; the
// button here starts exactly the cards listed. Main checks the plan again at that
// moment, and if a card has changed it hands the new plan back instead.

const cards = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;

/** Whether the runner may merge them, or they come back to you as pull requests. */
function delivery({ cards: all, base }: RunPlan): string {
  const merge = all.filter((c) => c.delivers === "merge").length;
  const pr = all.length - merge;
  if (merge === 0)
    return pr === 1
      ? "It opens a pull request for you to merge."
      : "Each one opens a pull request for you to merge.";
  if (pr === 0)
    return `Once reviewed, ${merge === 1 ? "it merges" : "they merge"} into \`${base}\` without asking you.`;
  return `Once reviewed, ${merge} ${merge === 1 ? "merges" : "merge"} into \`${base}\` without asking you, and ${pr} ${pr === 1 ? "opens a pull request" : "open pull requests"} for you.`;
}

function CardLine({ card }: { card: PlannedRunCard }) {
  const notes = [
    card.answered && "carries on with your answer",
    card.after.length > 0 && `after ${card.after.join(" and ")}`,
  ].filter(Boolean);
  return (
    <li className="py-2.5">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 break-words font-semibold">
          <span className="sr-only">{card.id} </span>
          {plainTitle(card.title)}
        </span>
        <span className="shrink-0 text-sm">
          {card.delivers === "merge" ? "Merges" : "Pull request"}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {[card.id, ...notes].join(", ")}
      </p>
      {card.problem && (
        <p className="mt-1 flex items-start gap-1.5 text-sm font-medium">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0 break-words">
            May be held: {card.problem}
          </span>
        </p>
      )}
    </li>
  );
}

/** What else the plan says: what stays, what goes and what's left out. */
function Notes({ plan }: { plan: RunPlan }) {
  const { drops, waiting, skipped, notes } = plan;
  return (
    <>
      {drops.length > 0 && (
        <p className="font-semibold">
          This drops the open question on {drops.join(" and ")}, and the card
          starts over. To keep its work, cancel, answer it and resume instead.
        </p>
      )}
      {waiting.length > 0 && (
        <p>
          {waiting.join(" and ")} {waiting.length === 1 ? "stays" : "stay"} held
          until you answer {waiting.length === 1 ? "it" : "them"}.
        </p>
      )}
      {(skipped.length > 0 || notes.length > 0) && (
        <details className="text-[15px]">
          <summary className="cursor-pointer rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            {[
              skipped.length > 0 && `${cards(skipped.length)} left out`,
              notes.length > 0 &&
                `${notes.length} ${notes.length === 1 ? "note" : "notes"}`,
            ]
              .filter(Boolean)
              .join(", ")}
          </summary>
          <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto text-sm">
            {skipped.map((s) => (
              <li key={s.card}>
                {s.card}: {s.reason}
              </li>
            ))}
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function PlanBody({ plan }: { plan: RunPlan }) {
  if (plan.blocked)
    return (
      <p>
        <Inline text={plan.blocked} />
      </p>
    );
  return (
    <>
      <p>
        <Inline text={delivery(plan)} />
        {plan.cards.length > 1 &&
          " Up to three are built at once, when their files don't overlap."}
      </p>
      <p>
        It uses your Claude plan, and keeps going if you close this window. You
        can stop it under Running.
      </p>
      <Notes plan={plan} />
    </>
  );
}

type Shown =
  | { at: "reading" }
  | { at: "failed"; reason: string }
  | { at: "plan"; plan: RunPlan; starting: boolean; problem: string | null };

function usePlan(repoPath: string, resume: boolean, onStarted: () => void) {
  const [shown, setShown] = useState<Shown>({ at: "reading" });
  const open = useRef(true);
  const set = useCallback((next: Shown) => {
    if (open.current) setShown(next);
  }, []);
  const read = useCallback(async () => {
    set({ at: "reading" });
    try {
      const r = await window.rachetari.run.plan(repoPath, resume);
      set(
        r.ok
          ? { at: "plan", plan: r.plan, starting: false, problem: null }
          : { at: "failed", reason: r.reason },
      );
    } catch (err) {
      set({ at: "failed", reason: errorMessage(err) });
    }
  }, [repoPath, resume, set]);
  useEffect(() => {
    open.current = true;
    void read();
    return () => {
      open.current = false;
    };
  }, [read]);

  const start = async (plan: RunPlan) => {
    set({ at: "plan", plan, starting: true, problem: null });
    const stay = (next: RunPlan, problem: string) =>
      set({ at: "plan", plan: next, starting: false, problem });
    try {
      const r = await window.rachetari.run.start(repoPath, plan);
      if (!r.ok) stay(r.plan ?? plan, r.reason);
      else if (open.current) onStarted();
    } catch (err) {
      stay(plan, errorMessage(err));
    }
  };
  return { shown, read, start };
}

function headline(shown: Shown, resume: boolean): string {
  if (shown.at === "reading") return "Reading the plan…";
  if (shown.at === "failed" || shown.plan.blocked)
    return "Nothing can start just now.";
  const n = cards(shown.plan.cards.length);
  return resume ? `Carry on with ${n}?` : `Start ${n}?`;
}

export function PlanTop({
  repoPath,
  resume,
  headingRef,
  onClose,
}: {
  repoPath: string;
  /** Carry the saved run on, or start the approved cards. */
  resume: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onClose: () => void;
}) {
  const { shown, read, start } = usePlan(repoPath, resume, onClose);
  const plan = shown.at === "plan" ? shown.plan : null;
  const ready = shown.at === "plan" && !shown.plan.blocked ? shown : null;
  return (
    <Frame
      about="The plan. Nothing has started."
      headline={headline(shown, resume)}
      headingRef={headingRef}
      aside={
        ready && (
          <ol
            aria-label="Cards in this run"
            tabIndex={0}
            className="mb-6 max-h-72 divide-y divide-foreground/15 overflow-y-auto text-[17px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {ready.plan.cards.map((c) => (
              <CardLine key={c.id} card={c} />
            ))}
          </ol>
        )
      }
      actions={
        <>
          {ready && (
            <Button
              size="lg"
              disabled={ready.starting}
              onClick={() => void start(ready.plan)}
            >
              {ready.starting ? "Starting…" : "Start the run"}
            </Button>
          )}
          {!ready && shown.at !== "reading" && (
            <Button size="lg" onClick={() => void read()}>
              Read it again
            </Button>
          )}
          <Button
            size="lg"
            variant="secondary"
            disabled={ready?.starting}
            onClick={onClose}
          >
            Cancel
          </Button>
        </>
      }
    >
      {shown.at === "failed" && (
        <p role="alert">
          <Inline text={`${shown.reason}.`} />
        </p>
      )}
      {plan && <PlanBody plan={plan} />}
      {ready?.problem && (
        <p role="alert" className="font-semibold">
          Not started: {ready.problem}.
        </p>
      )}
    </Frame>
  );
}
