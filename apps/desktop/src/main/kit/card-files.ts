// The cards /plan writes: cards/T-NNNN.md on the display branch, read together
// in a few git calls however many there are. A file's status stays as planned
// after the runner merges its card, so what has landed is read from the merges.
import { randomUUID } from "node:crypto";

import { git, orNone } from "./git-run";
import { type Card, parseCard } from "./parse";

export interface CardFile {
  id: string;
  /** Its path in the repo, e.g. cards/T-0054.md. */
  path: string;
  /** Null when the file doesn't parse as a card. */
  card: Card | null;
  /** The last commit that touched it (ISO time), or null. */
  at: string | null;
  /** Set once the card is finished: its status says so, or its branch merged. */
  landed: {
    by: "status" | "merge";
    at: string | null;
    pr: number | null;
  } | null;
}

export const cardPath = (id: string) => `cards/${id}.md`;

/** GitHub's and git's merge subjects for a card branch. */
const MERGED =
  /^Merge (?:pull request #(\d+) from [^/\s]+\/|(?:remote-tracking )?branch '(?:origin\/)?)card\/(T-\d{4,})/;
/** A card merged into another card's branch hasn't landed. */
const INTO_CARD = / into '?card\//;
/** The subject of a squashed runner PR: its title and number. */
const SQUASHED = /^card (T-\d{4,}) \(#(\d+)\)$/;

/** The card branches merged at `ref`: when, and through which PR. */
async function merges(
  repo: string,
  ref: string,
): Promise<Map<string, { at: string; pr: number | null }>> {
  const out = await git(repo, [
    "log",
    "--format=%cI%x09%s",
    "--grep=card/T-",
    "--grep=^card T-",
    ref,
  ]).catch(orNone(""));
  const found = new Map<string, { at: string; pr: number | null }>();
  for (const line of out.split("\n")) {
    const [at = "", subject = ""] = line.split("\t");
    const merge = INTO_CARD.test(subject) ? null : MERGED.exec(subject);
    const squash = SQUASHED.exec(subject);
    const id = merge?.[2] ?? squash?.[1];
    const pr = merge?.[1] ?? squash?.[2];
    // Newest first: the last merge is the one that counts.
    if (id && !found.has(id)) found.set(id, { at, pr: pr ? Number(pr) : null });
  }
  return found;
}

/** When each file under cards/ was last touched, by path. */
async function touched(
  repo: string,
  ref: string,
): Promise<Map<string, string>> {
  const out = await git(repo, [
    "log",
    "--format=%x00%cI",
    "--name-only",
    ref,
    "--",
    "cards",
  ]).catch(orNone(""));
  const times = new Map<string, string>();
  for (const commit of out.split("\0")) {
    const [at = "", ...paths] = commit.split("\n");
    for (const path of paths) if (path && !times.has(path)) times.set(path, at);
  }
  return times;
}

/** Several files' text at `ref` in one git call, in the order asked. */
async function texts(
  repo: string,
  ref: string,
  paths: string[],
): Promise<string[]> {
  const mark = randomUUID();
  const out = await git(repo, ["cat-file", `--batch=${mark}`], "read", {
    input: paths.map((p) => `${ref}:${p}\n`).join(""),
  });
  return out
    .split(`${mark}\n`)
    .slice(1)
    .map((t) => t.replace(/\n$/, ""));
}

/** Every cards/T-NNNN.md at `ref`, by card id. */
export async function readCardFiles(
  repo: string,
  ref: string,
): Promise<Map<string, CardFile>> {
  const ids = (
    await git(repo, ["ls-tree", "--name-only", `${ref}:cards`]).catch(
      orNone(""),
    )
  )
    .split("\n")
    .flatMap((n) => /^(T-\d{4,})\.md$/.exec(n)?.[1] ?? []);
  if (ids.length === 0) return new Map();
  const [bodies, times, merged] = await Promise.all([
    texts(repo, ref, ids.map(cardPath)),
    touched(repo, ref),
    merges(repo, ref),
  ]);
  return new Map(
    ids.map((id, i): [string, CardFile] => {
      const path = cardPath(id);
      const card = parseCard(bodies[i] ?? "");
      const at = times.get(path) ?? null;
      const merge = merged.get(id);
      const done = card?.status.toLowerCase() === "done";
      return [
        id,
        {
          id,
          path,
          card,
          at,
          landed: done
            ? { by: "status", at, pr: card.pr ?? merge?.pr ?? null }
            : merge
              ? { by: "merge", at: merge.at, pr: merge.pr ?? card?.pr ?? null }
              : null,
        },
      ];
    }),
  );
}
