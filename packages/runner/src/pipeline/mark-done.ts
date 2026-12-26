import { join } from "node:path";

import { parseCard } from "@arynbht/rachetari-card";

import type { CardRunInput, PipelineDeps } from "./types.js";

const BACKLOG = "BACKLOG.md";

/** The card's text with its status set to done; undefined when it has no status line. */
export function withStatusDone(text: string): string | undefined {
  const done = text.replace(
    /^(status:[ \t]*)[^#\r\n]*?([ \t]*(?:#.*)?\r?)$/im,
    "$1done$2",
  );
  return parseCard(done).status === "done" ? done : undefined;
}

/** The card's "Parked" lines as they go in `BACKLOG.md`: dated, and naming the card. */
export const parkedLines = (
  cardText: string,
  cardId: string,
  now: number,
): string[] =>
  parseCard(cardText)
    .parked.map((l) => l.trim())
    .filter((l) => l !== "" && !/^(?:\(?none\.?\)?\.?|<.*>)$/i.test(l))
    .map((l) =>
      /^\d{4}-\d\d-\d\d /.test(l)
        ? `- ${l}`
        : `- ${new Date(now).toISOString().slice(0, 10)} ${l} · seen on ${cardId}`,
    );

/** `BACKLOG.md` with these lines at the end of "Parked"; undefined when nothing changes. */
export function withParked(
  backlog: string,
  lines: string[],
): string | undefined {
  const eol = backlog.includes("\r\n") ? "\r\n" : "\n";
  const all = backlog.split(/\r?\n/);
  const start = all.findIndex((l) => /^## Parked\s*$/.test(l));
  const fresh = lines.filter((l) => !all.includes(l));
  if (start === -1 || fresh.length === 0) return undefined;
  const next = all.findIndex((l, i) => i > start && /^## /.test(l));
  let end = next === -1 ? all.length : next;
  while (end > start + 1 && all[end - 1]?.trim() === "") end--;
  return [
    ...all.slice(0, end),
    ...(end === start + 1 ? [""] : []),
    ...fresh,
    ...(next === -1 ? [""] : all.slice(end)),
  ].join(eol);
}

/**
 * Commits `status: done` in the card on its own branch, right before delivery. The base
 * then learns the card is finished however the owner merges the PR: a squash or a rebase
 * leaves no merge commit naming the card, and the next run would build it again. With
 * `toBacklog` the card's parked notes go in `BACKLOG.md` in the same commit; open PRs would
 * conflict there, so theirs are listed in the body. Returns the card's title and notes.
 * Anything that fails here is left out, never a hold.
 */
export async function markCardDone(
  deps: Pick<PipelineDeps, "fs" | "git" | "now">,
  input: Pick<CardRunInput, "cardPath" | "cardId">,
  cwd: string,
  toBacklog = false,
): Promise<{ title?: string | undefined; parked: string[] }> {
  const read = (path: string) => deps.fs.readText(path).catch(() => undefined);
  const path = join(cwd, input.cardPath);
  const text = await read(path);
  if (text === undefined) return { parked: [] };
  const { title, status } = parseCard(text);
  const parked = parkedLines(text, input.cardId, deps.now());
  const backlogPath = join(cwd, BACKLOG);
  const backlog = toBacklog ? await read(backlogPath) : undefined;
  const files: Array<{ rel: string; was: string; now: string | undefined }> = [
    {
      rel: input.cardPath,
      was: text,
      now: status === "done" ? undefined : withStatusDone(text),
    },
    {
      rel: BACKLOG,
      was: backlog ?? "",
      now: backlog === undefined ? undefined : withParked(backlog, parked),
    },
  ];
  const changed = files.flatMap(({ now, ...f }) =>
    now === undefined ? [] : [{ ...f, now }],
  );
  const { writeText } = deps.fs;
  if (changed.length > 0 && writeText) {
    for (const f of changed) await writeText(join(cwd, f.rel), f.now);
    const args = ["commit", "-m", `card ${input.cardId}: done`, "--"];
    const r = await deps.git.run([...args, ...changed.map((f) => f.rel)], cwd);
    if (r.code !== 0)
      for (const f of changed) await writeText(join(cwd, f.rel), f.was);
  }
  return { title: title ?? undefined, parked };
}
