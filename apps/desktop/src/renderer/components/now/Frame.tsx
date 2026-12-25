import type { ReactNode, Ref } from "react";

import { Inline } from "../Inline";

/** Shorter questions are set larger; a paragraph of one still fits. */
function headlineSize(length: number): string {
  if (length <= 60) return "text-[43px] leading-[1.06] tracking-[-0.032em]";
  if (length <= 130) return "text-[32px] leading-[1.12] tracking-[-0.026em]";
  return "text-[22px] leading-[1.28] tracking-[-0.012em]";
}

/**
 * The top of Now: a line that says which card, a headline that says what it
 * needs, a short explanation and its buttons, with what there is to see beside.
 */
export function Frame({
  about,
  headline,
  headingRef,
  children,
  actions,
  aside,
}: {
  about: string;
  headline: string;
  headingRef?: Ref<HTMLHeadingElement> | undefined;
  children?: ReactNode;
  actions?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div
      className={`grid gap-x-14 gap-y-6 ${aside ? "lg:grid-cols-[minmax(0,1fr)_438px]" : ""}`}
    >
      <div className="min-w-0 pb-8">
        <p className="text-base font-medium text-muted-foreground">{about}</p>
        <h3
          ref={headingRef}
          tabIndex={-1}
          className={`mb-3 mt-1.5 max-w-[24em] text-balance break-words font-bold focus:outline-none ${headlineSize(headline.length)}`}
        >
          <Inline text={headline} />
        </h3>
        <div className="max-w-[36em] space-y-2.5 break-words text-[17px] leading-[1.45]">
          {children}
        </div>
        {actions && (
          <div className="mt-6 flex flex-wrap items-start gap-2.5">
            {actions}
          </div>
        )}
      </div>
      {aside && <div className="min-w-0">{aside}</div>}
    </div>
  );
}
