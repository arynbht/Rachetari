import { type ReactNode, useLayoutEffect } from "react";

import type { Tone } from "@/lib/now-cards";
import type { Says } from "@/lib/tones";

/**
 * Every screen but Now: a top that says in one sentence how things stand, in the
 * colour of the answer, and the screen itself on a sheet under it. The header
 * shares the colour, so the colour is told to the app, which paints both. The
 * sheet scrolls and the top stays, so the answer is always in sight.
 */
export function Page({
  name,
  says,
  onTone,
  width = "max-w-5xl",
  about,
  detail,
  aside,
  compact = false,
  fill = false,
  children,
}: {
  name: string;
  says: Says;
  onTone: (tone: Tone) => void;
  width?: string;
  /** Beside the name: where this was read from, and when. */
  about?: ReactNode;
  /** Under the sentence. */
  detail?: ReactNode;
  /** At the right: the screen's buttons, or what there is to see. */
  aside?: ReactNode;
  /** Only the sentence, small: something is open below that needs the room. */
  compact?: boolean;
  /** The sheet is as tall as the window leaves it and never scrolls. */
  fill?: boolean;
  children: ReactNode;
}) {
  const { tone, headline } = says;
  // Before the paint, so the header never shows the last screen's colour.
  useLayoutEffect(() => onTone(tone), [tone, onTone]);
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* pr-3 is the sheet's scrollbar, so the two line up. */}
      <div className="shrink-0 pr-3">
        <div
          className={`mx-auto flex flex-wrap items-end justify-between gap-x-10 gap-y-4 px-9 ${width} ${compact ? "pb-3" : "pb-7 pt-3"}`}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 className="text-base font-medium text-muted-foreground">
                {name}
              </h2>
              {about && <div className="min-w-0">{about}</div>}
            </div>
            <p
              className={`text-balance font-bold ${compact ? "text-[22px] leading-[1.28] tracking-[-0.012em]" : "mt-0.5 text-[32px] leading-[1.12] tracking-[-0.026em]"}`}
            >
              {headline}
            </p>
            {detail && !compact && (
              <div className="mt-2 text-sm text-muted-foreground">{detail}</div>
            )}
          </div>
          {aside && <div className="min-w-0">{aside}</div>}
        </div>
      </div>
      {/* relative keeps an sr-only caption in here from stretching the window. */}
      {fill ? (
        <div className="tone-page relative flex min-h-[16rem] flex-1 rounded-t-xl pr-3">
          <div
            className={`mx-auto flex min-w-0 flex-1 flex-col px-9 py-6 ${width}`}
          >
            {children}
          </div>
        </div>
      ) : (
        <div className="tone-page relative min-h-[16rem] flex-1 overflow-y-auto rounded-t-xl [scrollbar-gutter:stable]">
          <div className={`mx-auto px-9 py-6 ${width}`}>{children}</div>
        </div>
      )}
    </div>
  );
}
