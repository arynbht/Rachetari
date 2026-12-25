import { Check, CircleDot, X } from "lucide-react";
import { type ReactNode, type Ref, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { headlineOf, type NowCard } from "@/lib/now-cards";
import { ago, span } from "@/lib/time";
import { useTaskWhy } from "@/lib/use-task-why";

import type { NowQuestionGroup } from "../../../shared/ipc";
import type { RunCard, RunMoment } from "../../../shared/run";
import { readRunAnswer } from "../../../shared/run-answer";
import { AcceptAll, AnswerQuestion } from "../AnswerControls";
import { CiBadge } from "../CiBadge";
import { useCiState } from "../CiLine";
import { Inline } from "../Inline";
import { quietSince } from "../RunPanel";
import { MarkReady } from "../tasks/MarkReady";
import { AnswerRun } from "./AnswerRun";
import { Frame } from "./Frame";
import { Shots, useShots } from "./Shots";

// One card at the top of Now, by what it needs. What to do comes from main in
// words; a button is there only for what the shell can do itself.

export interface TopCardProps {
  repoPath: string;
  card: NowCard;
  now: number;
  /** The card's open questions, and who holds the card. */
  group: NowQuestionGroup | null;
  heldBy: string | null;
  headingRef: Ref<HTMLHeadingElement>;
  /** The run's cards can still move, so an answer waits for the next resume. */
  runGoing: boolean;
  /** Brings up the plan that carries the run on. */
  onResume: () => void;
  /** Keeps this card up when saving its answer moves it to another column. */
  onStay: () => void;
  /** "Back to ..." and "Open the card", for the end of the row of buttons. */
  more: ReactNode;
}

const waiting = (card: NowCard, now: number) =>
  card.need?.at
    ? `, waiting ${ago(card.need.at, now).replace(/ ago$/, "")}`
    : "";

/** A card's text, a paragraph for each blank-line break. */
function Text({ children }: { children: string }) {
  if (!children) return null;
  return children.split(/\n\s*\n/).map((p, i) => (
    <p key={i}>
      <Inline text={p} />
    </p>
  ));
}

const MARK = {
  ok: <Check className="h-[17px] w-[17px]" />,
  bad: <X className="h-[17px] w-[17px]" />,
  now: <CircleDot className="h-[17px] w-[17px]" />,
};

/** What has happened to a card in its run, oldest first. */
function Story({ story, now }: { story: RunMoment[]; now: number }) {
  return (
    <ol aria-label="What has happened" className="grid gap-2 pb-8 text-base">
      {story.map((m, i) => (
        <li
          key={i}
          className={`grid grid-cols-[18px_minmax(0,1fr)_auto] items-start gap-2.5 ${m.mark === "now" ? "font-bold" : ""}`}
        >
          <span aria-hidden className="mt-[3px]">
            {MARK[m.mark]}
          </span>
          <span className="break-words">{m.text}</span>
          <span className="text-sm font-normal leading-6 text-muted-foreground">
            {m.at &&
              (m.mark === "now"
                ? span(now - Date.parse(m.at))
                : ago(m.at, now))}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What there is to see: the card's pictures, else its story, else what failed. */
function useAside(repoPath: string, card: NowCard, now: number): ReactNode {
  const { run } = card;
  const shots = useShots(
    repoPath,
    card.task?.source === "next-up" ? null : cardIdOf(card),
    `${run?.last?.at ?? ""}${card.task?.updated ?? ""}`,
  );
  if (shots.length > 0) return <Shots shots={shots} />;
  const failed = run?.held?.detail.trim() ?? "";
  if (failed.includes("\n"))
    return (
      <pre
        tabIndex={0}
        aria-label="What failed"
        className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-quiet p-3.5 font-mono text-[13px] leading-5"
      >
        {failed}
      </pre>
    );
  const story = run?.story ?? [];
  // One line on its own only repeats the headline.
  return story.length > 1 ? <Story story={story} now={now} /> : null;
}

/** The id pictures are kept under; an unreadable card has only its branch. */
const cardIdOf = (card: NowCard): string | null =>
  /^[A-Za-z0-9][\w.-]*$/.test(card.id) ? card.id : null;

function QuestionCard(p: TopCardProps & { group: NowQuestionGroup }) {
  const { card, group, heldBy, repoPath } = p;
  const [at, setAt] = useState(0);
  const many = group.questions.length;
  const q = group.questions[Math.min(at, many - 1)];
  const aside = useAside(repoPath, card, p.now);
  if (!q) return null;
  const { headline, rest } = headlineOf(q.ask);
  return (
    <Frame
      about={`${card.id} ${card.title}${waiting(card, p.now)}${many > 1 ? `, question ${q.n} of ${many}` : ""}`}
      headline={headline}
      headingRef={p.headingRef}
      aside={aside}
      actions={
        <>
          {group.file ? (
            <>{p.more}</>
          ) : (
            // key keeps one question's answer off another's.
            <AnswerQuestion
              key={`${group.branch}#${q.ask}`}
              repoPath={repoPath}
              group={group}
              question={q}
              heldBy={heldBy}
            >
              {many > 1 && (
                <AcceptAll repoPath={repoPath} group={group} heldBy={heldBy} />
              )}
              {p.more}
            </AnswerQuestion>
          )}
          {many > 1 && (
            <Button
              size="lg"
              variant="ghost"
              onClick={() => setAt((i) => (i + 1) % many)}
            >
              Next question
            </Button>
          )}
        </>
      }
    >
      <Text>{rest}</Text>
      {q.recommended !== null ? (
        <p>
          <b className="font-semibold">Recommended:</b>{" "}
          <Inline text={q.recommended} />
        </p>
      ) : (
        <p>The card doesn&apos;t recommend an answer.</p>
      )}
      {q.options.length > 0 && (
        <p>
          <b className="font-semibold">Other options:</b>{" "}
          <Inline text={q.options.join("; ")} />
        </p>
      )}
      {group.file && card.need && <Text>{card.need.todo}</Text>}
    </Frame>
  );
}

const NEED_HEADLINE = {
  approve: "Ready for you to approve.",
  question: "Stopped, with no question written down.",
  held: "Held overnight.",
  "run-held": "Held by the runner.",
  merge: "Ready for you to merge.",
  unreadable: "This card can't be read.",
};

/** A pull request's address: from the run, else from GitHub's list of open ones. */
function usePrUrl(card: NowCard): string | null {
  const ci = useCiState();
  const pr = ci?.prs.find((x) => x.branch === card.need?.branch);
  return card.run?.prUrl ?? pr?.url ?? null;
}

function NeedCard(p: TopCardProps) {
  const { card, repoPath } = p;
  const need = card.need;
  const why = useTaskWhy(repoPath, need?.kind === "approve" ? card.task : null);
  const prUrl = usePrUrl(card);
  const ci = useCiState();
  const aside = useAside(repoPath, card, p.now);
  if (!need) return null;
  return (
    <Frame
      about={`${need.kind === "unreadable" ? card.id : `${card.id} ${card.title}`}${waiting(card, p.now)}`}
      headline={NEED_HEADLINE[need.kind]}
      headingRef={p.headingRef}
      aside={aside}
      actions={
        <>
          {need.kind === "approve" && card.task && (
            <MarkReady repoPath={repoPath} item={card.task} big />
          )}
          {card.run?.held?.reason === "usage-limit" && !p.runGoing && (
            <Button size="lg" onClick={p.onResume}>
              Resume the run
            </Button>
          )}
          {need.kind === "merge" && prUrl && (
            <a
              href={prUrl}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({ size: "lg" })}
            >
              Open the pull request
            </a>
          )}
          {p.more}
        </>
      }
    >
      <Text>{need.kind === "approve" ? why : need.why}</Text>
      <Text>{need.todo}</Text>
      <CiBadge branch={need.branch} state={ci} />
    </Frame>
  );
}

/** A builder's question, from the run: with its answer once it has one. */
function RunQuestionCard(p: TopCardProps & { question: string }) {
  const { card, question } = p;
  const aside = useAside(p.repoPath, card, p.now);
  const answer = card.run?.answer ?? null;
  const { headline } = headlineOf(question);
  // The item's own words also say which cards wait behind this one.
  const { rest } = headlineOf(card.need?.why ?? question);
  const said = answer === null ? null : readRunAnswer(answer);
  return (
    <Frame
      about={`${card.id} ${card.title}${said ? ", answered" : waiting(card, p.now)}`}
      headline={headline}
      headingRef={p.headingRef}
      aside={aside}
      actions={
        <AnswerRun
          repoPath={p.repoPath}
          cardId={card.id}
          question={question}
          headline={headline}
          answer={answer}
          onSaved={p.onStay}
        >
          {said && !p.runGoing && (
            <Button size="lg" onClick={p.onResume}>
              Resume the run
            </Button>
          )}
          {p.more}
        </AnswerRun>
      }
    >
      <Text>{rest}</Text>
      {said && (
        <div role="status" className="space-y-2.5">
          <p className="whitespace-pre-wrap">
            <b className="font-semibold">Your answer:</b> {said.text}
          </p>
          {said.files.length > 0 && (
            <p>
              <b className="font-semibold">It may also change:</b>{" "}
              <Inline text={said.files.map((f) => `\`${f}\``).join(", ")} />
            </p>
          )}
          <p>
            {p.runGoing
              ? "The run is still going. This card carries on the next time you resume it."
              : "This card carries on when you resume the run."}
          </p>
        </div>
      )}
    </Frame>
  );
}

/** What a running card's headline says, by its step. */
function runHeadline(run: RunCard): string {
  const again = (run.story ?? []).some((m) => m.mark === "bad");
  switch (run.step) {
    case "building":
      return run.label === "Fixing"
        ? "Fixing what the checks found."
        : "Being built.";
    case "checks":
      return run.label === "Checks failed"
        ? "The checks failed. It gets one more try."
        : "Being checked.";
    case "review":
      return again ? "Fixed, and being reviewed again." : "Being reviewed.";
    case "merging":
      return "Approved, and being merged.";
    default:
      return `${run.label}.`;
  }
}

function RunningCard(p: TopCardProps) {
  const { card, repoPath, now } = p;
  const why = useTaskWhy(repoPath, card.task);
  const aside = useAside(repoPath, card, now);
  const quiet = card.run ? quietSince(card.run, now) : null;
  const who = card.running?.heldBy ?? card.task?.heldBy ?? null;
  return (
    <Frame
      about={`${card.id} ${card.title}`}
      headline={
        card.run
          ? runHeadline(card.run)
          : `In progress${who ? ` on ${who}` : ""}.`
      }
      headingRef={p.headingRef}
      aside={aside}
      actions={p.more}
    >
      {quiet && (
        <p className="font-semibold">
          No word for {quiet}. The run may have stopped or crashed.
        </p>
      )}
      {card.running?.nextStep && !card.run ? (
        <p>
          <b className="font-semibold">Next step:</b>{" "}
          <Inline text={card.running.nextStep} />
        </p>
      ) : (
        <Text>{why}</Text>
      )}
      {!card.run && card.running?.lastCommitAt && (
        <p>Last commit {ago(card.running.lastCommitAt, now)}.</p>
      )}
      {card.run && !quiet && <p>There&apos;s nothing for you to do.</p>}
    </Frame>
  );
}

/** A card that waits its turn, or one that merged. */
function QuietCard(p: TopCardProps) {
  const { card, repoPath, now } = p;
  const why = useTaskWhy(repoPath, card.task);
  const aside = useAside(repoPath, card, now);
  const waits = card.task?.dependsOn.filter((d) => !d.done) ?? [];
  const when = card.task?.updated ? ago(card.task.updated, now) : null;
  return (
    <Frame
      about={
        card.tone === "ok"
          ? `${card.id}, merged${when ? ` ${when}` : ""}`
          : `${card.id}, ${card.note.toLowerCase().replace(/^after .*/, "waiting its turn")}`
      }
      headline={card.title}
      headingRef={p.headingRef}
      aside={aside}
      actions={p.more}
    >
      {waits.length > 0 && (
        <p>It starts once {waits.map((d) => d.id).join(" and ")} has merged.</p>
      )}
      {card.task?.source === "next-up" && (
        <p>This is a line in the backlog. It isn&apos;t a card yet.</p>
      )}
      <Text>{why}</Text>
    </Frame>
  );
}

export function TopCard(p: TopCardProps) {
  const { card, group } = p;
  const held = card.run?.held;
  if (held?.reason === "builder-question" && card.tone !== "ok")
    return <RunQuestionCard {...p} question={held.detail} />;
  if (card.tone === "run") return <RunningCard {...p} />;
  if (card.tone !== "need") return <QuietCard {...p} />;
  if (card.need?.kind === "question" && group)
    return <QuestionCard {...p} group={group} />;
  return <NeedCard {...p} />;
}
