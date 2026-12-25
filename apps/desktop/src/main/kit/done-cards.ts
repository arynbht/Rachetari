// The finished cards: cards/done/ on the display branch and the default branch,
// and the planned cards in cards/ that have landed. source.ts re-exports what the
// views read.
import { basename } from "node:path";

import type { DisplayBranch } from "../../shared/ipc";
import { type CardFile, idIn, readCardFiles } from "./card-files";
import { defaultBranch, git, orNone, show, showAll, shown } from "./git-run";
import { type Card, parseCard } from "./parse";

/** The files in cards/done/ at a ref; none when it has no such folder. */
async function doneFiles(
  repo: string,
  ref: string,
): Promise<{ name: string; blob: string }[]> {
  return (await git(repo, ["ls-tree", `${ref}:cards/done`]).catch(orNone("")))
    .split("\n")
    .filter((line) => line.endsWith(".md"))
    .map((line) => {
      const [entry = "", name = ""] = line.split("\t");
      return { name, blob: entry.split(" ")[2] ?? "" };
    });
}

/** Close times already looked up: one `git log` a file, and few files change. */
const closeTimes = new Map<string, string>();

/** When the last commit that touched a finished card's file was made, or null. */
async function closedAt(
  repo: string,
  ref: string,
  path: string,
  blob: string,
): Promise<string | null> {
  const key = [repo, ref, path, blob].join("\0");
  const known = closeTimes.get(key);
  if (known) return known;
  const at = (
    await git(repo, ["log", "-1", "--format=%cI", ref, "--", path]).catch(
      orNone(""),
    )
  ).trim();
  if (at) closeTimes.set(key, at);
  return at || null;
}

/**
 * The refs cards/done/ is read from: the display branch first, then the
 * default branch (once, when they're the same).
 */
async function doneRefs(
  repo: string,
  display?: DisplayBranch | null,
): Promise<string[]> {
  const [{ ref }, base] = await Promise.all([
    shown(repo, display),
    defaultBranch(repo),
  ]);
  return ref === base ? [ref] : [ref, base];
}

/** Whether a card branch's id is in cards/done/, which is read at most once. */
export function doneLookup(
  repo: string,
  display?: DisplayBranch | null,
): (branch: string) => Promise<boolean> {
  let doneIds: Promise<Set<string>> | null = null;
  return async (branch) => {
    const id = idIn(branch);
    if (!id) return false;
    doneIds ??= doneRefs(repo, display)
      .then((refs) => Promise.all(refs.map((r) => doneFiles(repo, r))))
      .then(
        (files) => new Set(files.flat().map((f) => basename(f.name, ".md"))),
      );
    return (await doneIds).has(id);
  };
}

export interface DoneCard {
  id: string;
  title: string;
  status: string;
  pr: number | null;
  /** When the file landed on the branch it was read from (ISO time), or null. */
  closedAt: string | null;
  path: string;
}

/** The planned cards that have landed, as finished cards. */
const landedCards = (planned: Map<string, CardFile>): DoneCard[] =>
  [...planned.values()].flatMap(({ id, path, card, landed }) =>
    landed
      ? [
          {
            id,
            title: card?.title ?? "(unreadable)",
            status: landed.by === "merge" ? "merged" : "done",
            pr: landed.pr,
            closedAt: landed.at,
            path,
          },
        ]
      : [],
  );

/**
 * The finished cards, newest first: in cards/done/ on the display branch and
 * the default branch (a file on both is read from the display branch), and the
 * planned cards in cards/ that have landed.
 */
export async function readDoneCards(
  repo: string,
  display?: DisplayBranch | null,
  files?: Map<string, CardFile>,
): Promise<DoneCard[]> {
  const planned =
    files ?? (await readCardFiles(repo, (await shown(repo, display)).ref));
  const seen = new Set<string>();
  const done: DoneCard[] = [];
  for (const ref of await doneRefs(repo, display)) {
    const listed = (await doneFiles(repo, ref))
      .map(({ name, blob }) => ({ path: `cards/done/${name}`, blob }))
      .filter(({ path }) => !seen.has(path));
    const texts = await showAll(
      repo,
      listed.map(({ path }) => `${ref}:${path}`),
    );
    for (const [i, { path, blob }] of listed.entries()) {
      seen.add(path);
      const card = parseCard(texts[i] ?? "");
      done.push({
        id: card?.id ?? basename(path, ".md"),
        title: card?.title ?? "(unreadable)",
        status: card?.status ?? "unreadable",
        pr: card?.pr ?? null,
        closedAt: await closedAt(repo, ref, path, blob),
        path,
      });
    }
  }
  const ids = new Set(done.map((d) => d.id));
  done.push(...landedCards(planned).filter((d) => !ids.has(d.id)));
  return done.sort((a, b) => b.id.localeCompare(a.id));
}

/**
 * A finished card's file on the display branch, else on the default branch,
 * parsed; null when it isn't a card.
 */
export async function readDoneCard(
  repo: string,
  path: string,
  display?: DisplayBranch | null,
): Promise<Card | null> {
  let text: string | null = null;
  for (const ref of await doneRefs(repo, display)) {
    text = await show(repo, ref, path);
    if (text !== null) break;
  }
  return text === null ? null : parseCard(text);
}
