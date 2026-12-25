import { type ReactNode, useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";

import {
  filesFrom,
  filesNamed,
  readRunAnswer,
} from "../../../shared/run-answer";

// The buttons that answer a builder's question. "Yes" and "No" only fill the
// form in: nothing is written until "Save answer", and a saved answer can be
// changed until the run is resumed.

interface Draft {
  text: string;
  files: string;
}

/** What was typed and not saved, by question, so looking at another card keeps it. */
const drafts = new Map<string, Draft>();

const FIELD =
  "w-full rounded-md border border-input bg-quiet px-3 py-2 text-[15px] text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring";

/** "Can I ...?" takes a yes or a no; "Which ...?" doesn't. */
const takesYesOrNo = (headline: string) =>
  /^(can|may|could|should|shall|is it ok|is it fine)\b.*\?$/i.test(headline) &&
  !/\bor\b/i.test(headline);

/** The files the answer adds to the card, with the ones the question names to pick. */
function Files({
  named,
  draft,
  onDraft,
}: {
  /** Files the question names, offered to add. */
  named: string[];
  draft: Draft;
  onDraft: (draft: Draft) => void;
}) {
  const id = useId();
  const files = filesFrom(draft.files);
  const offered = named.filter((f) => !files.includes(f));
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold">
        More files it may change
      </label>
      <input
        id={id}
        value={draft.files}
        placeholder="src/a.ts, src/b.ts"
        onChange={(e) => onDraft({ ...draft, files: e.target.value })}
        className={`${FIELD} placeholder:text-muted-foreground`}
      />
      {offered.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {offered.map((f) => (
            <Button
              key={f}
              type="button"
              size="sm"
              variant="secondary"
              className="max-w-full"
              onClick={() =>
                onDraft({ ...draft, files: [...files, f].join(", ") })
              }
            >
              <span className="truncate">Add {f}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function Form({
  cardId,
  named,
  draft,
  onDraft,
  onSave,
  onCancel,
}: {
  cardId: string;
  named: string[];
  draft: Draft;
  onDraft: (draft: Draft) => void;
  /** Saves it; resolves to why it couldn't, or null. */
  onSave: () => Promise<string | null>;
  onCancel: () => void;
}) {
  const id = useId();
  const text = useRef<HTMLTextAreaElement>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const field = text.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);
  return (
    <form
      className="max-w-xl basis-full space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setSaving(true);
        void onSave().then((reason) => {
          setProblem(reason);
          setSaving(false);
        });
      }}
    >
      {/* Side by side, so the board and Health stay in sight while you type. */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor={id} className="block text-sm font-semibold">
            Your answer<span className="sr-only"> on {cardId}</span>
          </label>
          <textarea
            ref={text}
            id={id}
            rows={2}
            value={draft.text}
            onChange={(e) => onDraft({ ...draft, text: e.target.value })}
            className={FIELD}
          />
        </div>
        <Files named={named} draft={draft} onDraft={onDraft} />
      </div>
      {problem && (
        <p role="alert" className="text-sm font-semibold text-bad">
          Not saved: {problem}.
        </p>
      )}
      <div className="flex gap-2.5">
        <Button type="submit" size="lg" disabled={saving || !draft.text.trim()}>
          Save answer
        </Button>
        <Button type="button" size="lg" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AnswerRun({
  repoPath,
  cardId,
  question,
  headline,
  answer,
  onSaved,
  children,
}: {
  repoPath: string;
  cardId: string;
  /** The builder's whole question, which the answer is saved against. */
  question: string;
  /** The sentence of it that asks. */
  headline: string;
  /** The answer it has already, or null. */
  answer: string | null;
  onSaved: () => void;
  /** More buttons for the same row. */
  children?: ReactNode;
}) {
  const key = [repoPath, cardId, question].join("\n");
  const [draft, setDraft] = useState<Draft | null>(drafts.get(key) ?? null);
  const opener = useRef<HTMLButtonElement>(null);
  const named = filesNamed(question);

  const keep = (next: Draft | null) => {
    if (next) drafts.set(key, next);
    else drafts.delete(key);
    setDraft(next);
  };
  const close = () => {
    keep(null);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const save = async (): Promise<string | null> => {
    if (!draft) return null;
    try {
      const saved = await window.rachetari.run.answer({
        repoPath,
        cardId,
        question,
        answer: { text: draft.text.trim(), files: filesFrom(draft.files) },
      });
      if (!saved.ok) return saved.reason;
      onSaved();
      close();
      return null;
    } catch (err) {
      return errorMessage(err);
    }
  };

  if (draft)
    return (
      <Form
        cardId={cardId}
        named={named}
        draft={draft}
        onDraft={keep}
        onSave={save}
        onCancel={close}
      />
    );
  const written = answer === null ? null : readRunAnswer(answer);
  const yesNo = written === null && takesYesOrNo(headline);
  const on = <span className="sr-only"> on {cardId}</span>;
  return (
    <>
      {yesNo && (
        <>
          <Button
            size="lg"
            onClick={() => keep({ text: "Yes.", files: named.join(", ") })}
          >
            Yes{on}
          </Button>
          <Button
            size="lg"
            variant="secondary"
            onClick={() => keep({ text: "No. ", files: "" })}
          >
            No{on}
          </Button>
        </>
      )}
      <Button
        ref={opener}
        size="lg"
        variant={yesNo || written ? "secondary" : "default"}
        onClick={() =>
          keep({
            text: written?.text ?? "",
            files: written?.files.join(", ") ?? "",
          })
        }
      >
        {written ? "Change the answer" : "Write an answer"}
        {on}
      </Button>
      {children}
    </>
  );
}
