/** A card's text with its `code` spans set as code. */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/`([^`]+)`/).map((part, i) =>
        i % 2 === 1 ? (
          <code
            key={i}
            className="break-words rounded-sm bg-quiet px-1 font-mono text-[0.88em]"
          >
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </>
  );
}
