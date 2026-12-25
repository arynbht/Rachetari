import { join } from "node:path";

import { parseCard } from "@arynbht/rachetari-card";

import type { CardRunInput, PipelineDeps } from "./types.js";

/** The card's text with its status set to done; undefined when it has no status line. */
export function withStatusDone(text: string): string | undefined {
  const done = text.replace(
    /^(status:[ \t]*)[^#\r\n]*?([ \t]*(?:#.*)?\r?)$/im,
    "$1done$2",
  );
  return parseCard(done).status === "done" ? done : undefined;
}

/**
 * Commits `status: done` in the card on its own branch, right before delivery. The base
 * then learns the card is finished however the owner merges the PR: a squash or a rebase
 * leaves no merge commit naming the card, and the next run would build it again. Returns
 * the card's title, for the PR. Anything that fails here is left out, never a hold.
 */
export async function markCardDone(
  deps: Pick<PipelineDeps, "fs" | "git">,
  input: Pick<CardRunInput, "cardPath" | "cardId">,
  cwd: string,
): Promise<string | undefined> {
  const path = join(cwd, input.cardPath);
  const text = await deps.fs.readText(path).catch(() => undefined);
  if (text === undefined) return undefined;
  const { title, status } = parseCard(text);
  const done = status === "done" ? undefined : withStatusDone(text);
  if (done !== undefined && deps.fs.writeText) {
    await deps.fs.writeText(path, done);
    const args = ["commit", "-m", `card ${input.cardId}: done`, "--"];
    const r = await deps.git.run([...args, input.cardPath], cwd);
    if (r.code !== 0) await deps.fs.writeText(path, text);
  }
  return title ?? undefined;
}
