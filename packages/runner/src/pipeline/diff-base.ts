import type { GitRunner } from "../preflight/types.js";
import type { CardRunInput } from "./types.js";

/** The branch a card is cut from and measured against. */
export const cutFrom = (input: Pick<CardRunInput, "base" | "stackedOn">) =>
  input.stackedOn?.branch ?? input.base ?? "develop";

/**
 * What a card's own changes are measured against: `base`, or `origin/<base>` when the
 * card has merged it in and the local `base` is behind it. Another runner may have moved
 * `origin/<base>`, and measured against the older local branch its files would count as
 * this card's (trial F51). A local `base` with commits of its own stays the measure.
 */
export async function diffBase(
  git: GitRunner,
  cwd: string,
  base: string,
): Promise<string> {
  const remote = `origin/${base}`;
  const counts = await git.run(
    ["rev-list", "--left-right", "--count", `${base}...${remote}`],
    cwd,
  );
  const [ahead, behind] = counts.stdout.trim().split(/\s+/).map(Number);
  if (counts.code !== 0 || ahead !== 0 || !behind) return base;
  const merged = await git.run(
    ["merge-base", "--is-ancestor", remote, "HEAD"],
    cwd,
  );
  return merged.code === 0 ? remote : base;
}
