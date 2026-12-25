import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";

import type { Shot } from "../../../shared/ipc";

/** The pictures the runner saved of a card; read again when `stamp` changes. */
export function useShots(
  repoPath: string,
  cardId: string | null,
  stamp: string,
): Shot[] {
  const [shots, setShots] = useState<Shot[]>([]);
  useEffect(() => {
    let live = true;
    setShots([]);
    if (cardId !== null)
      window.rachetari.shots.get(repoPath, cardId).then(
        (next) => live && setShots(next),
        // No pictures is the usual case, and the card is told without them.
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [repoPath, cardId, stamp]);
  return shots;
}

/** Every picture at its own size, starting from the one that was clicked. */
function Viewer({
  shots,
  from,
  onClose,
}: {
  shots: Shot[];
  from: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const figures = ref.current?.querySelectorAll("figure");
    figures?.item(from).scrollIntoView({ inline: "center" });
  }, [from]);
  return createPortal(
    <dialog
      ref={ref}
      aria-label="Pictures of this card"
      onClose={onClose}
      className="max-h-[92vh] max-w-[94vw] rounded-xl bg-background p-5 text-foreground backdrop:bg-black/70"
    >
      <div className="flex items-start gap-5 overflow-x-auto">
        {shots.map((s) => (
          <figure key={s.name} className="shrink-0">
            <figcaption className="mb-2 text-sm font-semibold">
              {s.name}
            </figcaption>
            <img
              src={s.src}
              alt={s.name}
              className="max-h-[74vh] w-auto rounded-lg border border-border"
            />
          </figure>
        ))}
      </div>
      <div className="mt-4 flex justify-end">
        <Button variant="secondary" onClick={() => ref.current?.close()}>
          Close
        </Button>
      </div>
    </dialog>,
    document.body,
  );
}

/** Up to two pictures beside the card, each opening all of them full size. */
export function Shots({ shots }: { shots: Shot[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    // Beside the text they run on under the board, which cuts them off; under
    // it, in a narrow window, they take a few lines.
    <div className="relative max-h-72 overflow-hidden lg:h-full lg:max-h-none lg:min-h-[21rem] lg:overflow-visible">
      <div className="flex justify-end gap-[18px] lg:absolute lg:inset-x-0 lg:top-0">
        {shots.slice(0, 2).map((s, i) => (
          <button
            key={s.name}
            type="button"
            aria-label={`${s.name}, open full size`}
            onClick={() => setOpen(i)}
            className="group w-[210px] shrink-0 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <span className="mb-2 block truncate text-[15px] font-semibold">
              {s.name}
            </span>
            <img
              src={s.src}
              alt=""
              className="w-full rounded-lg bg-black/80 transition-opacity duration-150 group-hover:opacity-90"
            />
          </button>
        ))}
      </div>
      {open !== null && (
        <Viewer shots={shots} from={open} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
