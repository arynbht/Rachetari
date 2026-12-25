import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";

import type {
  AnswerSpec,
  NowQuestion,
  NowQuestionGroup,
} from "../../shared/ipc";

// The buttons that answer a card's open questions from the top of Now, and
// the diff dialog they share. Every action asks the main process for a preview
// (nothing is written), shows that diff, and only a confirm applies it. A
// refusal from the write path is shown with its reason and nothing is applied.

export type Stage =
  | { at: "idle" }
  | { at: "reading" }
  | { at: "review"; diff: string }
  | { at: "applying"; diff: string }
  | { at: "refused"; reason: string };

/**
 * The question as the card's line has it, in the template's shape, which is
 * what the write path names a question by.
 */
export function questionLine(q: NowQuestion): string {
  if (q.recommended === null) return q.ask;
  const options =
    q.options.length > 0 ? ` Options: ${q.options.join("; ")}.` : "";
  return `${q.ask} — Recommended: ${q.recommended}.${options}`;
}

/** The diff dialog: reviewing a preview, or the reason a write was refused. */
export function DiffDialog({
  title,
  stage,
  onConfirm,
  onClose,
}: {
  title: string;
  stage: Stage;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const open = stage.at !== "idle" && stage.at !== "reading";

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  const diff = stage.at === "review" || stage.at === "applying";
  // In the body, so the dialog has the page's colours and not the card's.
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (stage.at !== "applying") onClose();
      }}
      className="w-[min(40rem,90vw)] rounded-xl bg-background p-5 text-foreground backdrop:bg-black/60"
    >
      <h3 id={titleId} className="text-lg font-semibold">
        {title}
      </h3>
      {diff && (
        <>
          <p className="mt-1 text-sm text-muted-foreground">
            This change to CARD.md is committed only when you confirm.
          </p>
          <pre
            tabIndex={0}
            aria-label="Diff of CARD.md"
            className="mt-2 max-h-72 overflow-auto rounded bg-muted p-2 font-mono text-xs"
          >
            {stage.diff}
          </pre>
        </>
      )}
      {stage.at === "refused" && (
        <p role="alert" className="mt-2 text-sm text-bad">
          Not applied: {stage.reason}
        </p>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={stage.at === "applying"}
          onClick={onClose}
        >
          {diff ? "Cancel" : "Close"}
        </Button>
        {diff && (
          <Button
            type="button"
            size="sm"
            disabled={stage.at === "applying"}
            onClick={onConfirm}
          >
            {stage.at === "applying" ? "Committing…" : "Confirm and commit"}
          </Button>
        )}
      </div>
    </dialog>,
    document.body,
  );
}

/** Preview, then (on confirm) apply, one answer to one card's questions. */
function useAnswer(repoPath: string, branch: string) {
  const [stage, setStage] = useState<Stage>({ at: "idle" });
  const [spec, setSpec] = useState<AnswerSpec | null>(null);

  const start = async (next: AnswerSpec) => {
    setSpec(next);
    setStage({ at: "reading" });
    try {
      const p = await window.rachetari.card.answerPreview(
        repoPath,
        branch,
        next,
      );
      setStage(
        p.ok
          ? { at: "review", diff: p.diff }
          : { at: "refused", reason: p.reason },
      );
    } catch (err) {
      setStage({ at: "refused", reason: errorMessage(err) });
    }
  };

  const confirm = async () => {
    if (stage.at !== "review" || !spec) return;
    setStage({ at: "applying", diff: stage.diff });
    try {
      const r = await window.rachetari.card.answerApply(
        repoPath,
        branch,
        spec,
        stage.diff,
      );
      setStage(r.ok ? { at: "idle" } : { at: "refused", reason: r.reason });
    } catch (err) {
      setStage({ at: "refused", reason: errorMessage(err) });
    }
  };

  return {
    stage,
    start,
    confirm,
    close: () => setStage({ at: "idle" }),
    busy: stage.at === "reading" || stage.at === "applying",
  };
}

/** What was typed and not sent, by question, so looking at another card keeps it. */
const drafts = new Map<string, string>();

function HeldNote({ by }: { by: string }) {
  return (
    <span className="text-sm">Held by {by}: can&apos;t be answered here</span>
  );
}

/** "Accept all recommended" for a card with several questions. */
export function AcceptAll({
  repoPath,
  group,
  heldBy,
}: {
  repoPath: string;
  group: NowQuestionGroup;
  /** Who holds the card, or null; a held card can't be answered. */
  heldBy: string | null;
}) {
  const a = useAnswer(repoPath, group.branch);
  if (!group.questions.some((q) => q.recommended !== null)) return null;
  return (
    <>
      <Button
        type="button"
        size="lg"
        variant="secondary"
        disabled={a.busy || heldBy !== null}
        onClick={() => void a.start({ kind: "acceptAll" })}
      >
        Accept all recommended
        <span className="sr-only"> for {group.id}</span>
      </Button>
      <DiffDialog
        title={`Accept all recommended answers on ${group.id}`}
        stage={a.stage}
        onConfirm={() => void a.confirm()}
        onClose={a.close}
      />
    </>
  );
}

/** "Accept recommended" and a free-text "Answer" box for one question. */
export function AnswerQuestion({
  repoPath,
  group,
  question,
  heldBy,
  children,
}: {
  repoPath: string;
  group: NowQuestionGroup;
  question: NowQuestion;
  /** Who holds the card, or null; a held card can't be answered. */
  heldBy: string | null;
  /** More buttons for the same row. */
  children?: ReactNode;
}) {
  const a = useAnswer(repoPath, group.branch);
  const line = questionLine(question);
  const draftKey = [repoPath, group.branch, line].join("\n");
  const [text, setText] = useState(drafts.get(draftKey) ?? "");
  const [typing, setTyping] = useState(text !== "");
  const inputId = useId();
  const ref = `question ${question.n} on ${group.id}`;

  const type = (next: string) => {
    setText(next);
    if (next) drafts.set(draftKey, next);
    else drafts.delete(draftKey);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {question.recommended !== null && (
          <Button
            type="button"
            size="lg"
            disabled={a.busy || heldBy !== null}
            onClick={() => void a.start({ kind: "accept", question: line })}
          >
            Accept recommended
            <span className="sr-only"> for {ref}</span>
          </Button>
        )}
        <Button
          type="button"
          size="lg"
          variant={question.recommended === null ? "default" : "secondary"}
          disabled={heldBy !== null}
          aria-expanded={typing}
          onClick={() => setTyping((t) => !t)}
        >
          Write an answer<span className="sr-only"> to {ref}</span>
        </Button>
        {children}
      </div>
      {heldBy !== null && <HeldNote by={heldBy} />}
      {typing && (
        <form
          className="max-w-xl space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim())
              void a.start({ kind: "text", question: line, text: text.trim() });
          }}
        >
          <label htmlFor={inputId} className="block text-sm font-semibold">
            Your answer<span className="sr-only"> to {ref}</span>
          </label>
          <textarea
            id={inputId}
            value={text}
            onChange={(e) => type(e.target.value)}
            rows={2}
            className="w-full rounded-md border border-input bg-quiet px-3 py-2 text-[15px] text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
          />
          <Button type="submit" disabled={a.busy || !text.trim()}>
            Review answer
          </Button>
        </form>
      )}
      <DiffDialog
        title={`Answer ${ref}`}
        stage={a.stage}
        onConfirm={() => void a.confirm()}
        onClose={a.close}
      />
    </div>
  );
}
