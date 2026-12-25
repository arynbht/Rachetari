import type { Context } from "../context.js";
import type { Outcome } from "../outcome.js";

export interface Check {
  /** An id from kit/setup/attacks.md, or `keys.*`. */
  id: string;
  title: string;
  run(ctx: Context): Promise<Outcome[]>;
}
