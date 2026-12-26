/** The parts of a design a change can touch. `colour` is counted only to say so. */
export type Kind =
  "layout" | "markup" | "type" | "spacing" | "shape" | "colour";

/** One thing a file says about how the page looks, such as `border-radius:8px`. */
export interface Fact {
  kind: Kind;
  key: string;
  /** The custom property this fact defines, such as `--radius`. */
  defines?: string;
  /** The value alone, of a declaration or a definition. */
  value?: string;
}

/** Where the bracket at `at` closes (index after it), or the end of the text. */
export function closing(src: string, at: number): number {
  const open = src[at];
  const close = open === "{" ? "}" : open === "(" ? ")" : "]";
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    const c = src[i] ?? "";
    if (c === '"' || c === "'" || c === "`") i = endOfString(src, i);
    else if (c === open) depth += 1;
    else if (c === close && --depth === 0) return i + 1;
  }
  return src.length;
}

/** The index of the quote that ends the string at `at`; an apostrophe in prose ends nowhere. */
export function endOfString(src: string, at: number): number {
  const quote = src[at];
  for (let i = at + 1; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") i += 1;
    else if (c === quote) return i;
    else if (c === "\n" && quote !== "`") return at;
  }
  return at;
}

/** Takes out every `open … close` span; an unclosed one runs to the end. */
export function without(src: string, open: string, close: string): string {
  let out = "";
  let from = 0;
  for (;;) {
    const at = src.indexOf(open, from);
    if (at < 0) return out + src.slice(from);
    out += `${src.slice(from, at)} `;
    const end = src.indexOf(close, at + open.length);
    if (end < 0) return out;
    from = end + close.length;
  }
}
