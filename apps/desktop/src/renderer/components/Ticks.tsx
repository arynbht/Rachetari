/**
 * One mark per thing counted, in its colour. Only ever beside the same counts in
 * words, so it's hidden from a screen reader.
 */
export function Ticks({
  counts,
  className = "",
}: {
  counts: { n: number; fill: string }[];
  className?: string;
}) {
  return (
    <span aria-hidden className={`flex flex-wrap gap-1 ${className}`}>
      {counts.flatMap(({ n, fill }) =>
        Array.from({ length: n }, (_, i) => (
          <span
            key={`${fill}-${i}`}
            className={`h-3.5 w-1.5 rounded-full ${fill}`}
          />
        )),
      )}
    </span>
  );
}
