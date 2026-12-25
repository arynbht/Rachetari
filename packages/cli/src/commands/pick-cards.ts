import { join } from "node:path";

import { parseCard, validateCard } from "@arynbht/rachetari-card";
import {
  type GitRunner,
  type LoopCard,
  mergedOnBase,
  waitsOnOrigin,
} from "@arynbht/rachetari-runner";

import { Refusal } from "./refusal.js";

const MIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export interface FoundCard {
  file: string;
  card: LoopCard;
  ok: boolean;
  approved: boolean;
  done: boolean;
  problem?: string;
}

interface CardFiles {
  /** File names (not paths) in a folder; empty when it does not exist. */
  listDir(path: string): Promise<string[]>;
  readText(path: string): Promise<string>;
}

interface At {
  git: GitRunner;
  repo: string;
  base: string;
}

/** Every card file in the main checkout's `cards/`, read and checked. */
export async function discover(
  env: { fs: CardFiles },
  repo: string,
): Promise<{ all: FoundCard[] }> {
  const names = (await env.fs.listDir(join(repo, "cards")))
    .filter((n) => n.endsWith(".md") && n.toUpperCase() !== "TEMPLATE.MD")
    .sort();
  const all: FoundCard[] = [];
  for (const file of names) {
    const text = await env.fs.readText(join(repo, "cards", file));
    const r = validateCard(parseCard(text));
    const cardId = r.card.id ?? file.replace(/\.md$/, "");
    all.push({
      file,
      ok: r.ok && MIN_ID.test(cardId),
      approved: r.approved,
      done: r.card.status === "done",
      ...(r.ok ? {} : { problem: r.errors[0]?.message ?? "invalid" }),
      card: {
        cardId,
        cardPath: `cards/${file}`,
        cardText: text,
        filesInScope: r.card.filesInScope.map((f) => f.replaceAll("\\", "/")),
        ...(r.card.dependsOn.length ? { dependsOn: r.card.dependsOn } : {}),
        gate: r.card.risk === "low" ? ("low" as const) : ("needs-you" as const),
      },
    });
  }
  return { all };
}

/** Merged into the base, here or on origin (a PR merged on GitHub and not pulled yet). */
const merged = async ({ git, repo, base }: At, id: string) =>
  (await mergedOnBase(git, repo, base, id)) ||
  (await mergedOnBase(git, repo, `origin/${base}`, id));

/** Why a card in `cards/` is left out of a run that names no cards; undefined to run it. */
export async function whyNot(
  at: At,
  c: FoundCard,
): Promise<string | undefined> {
  const id = c.card.cardId;
  if (!c.ok) return `not valid: ${c.problem ?? "bad id"}`;
  if (c.done) return "done";
  if (!c.approved) return "not approved (Status is not ready)";
  if (await merged(at, id)) return `already merged into ${at.base}`;
  if (await waitsOnOrigin(at.git, at.repo, at.base, id))
    return `card/${id} is on origin, waiting to be merged`;
  return undefined;
}

/** The explicit `--cards` ids, in order. */
export async function pickNamed(
  at: At,
  all: FoundCard[],
  list: string,
): Promise<LoopCard[]> {
  const out: LoopCard[] = [];
  for (const id of list.split(",").map((s) => s.trim())) {
    if (!id) continue;
    const hit = all.find((c) => c.card.cardId === id);
    if (!hit) throw new Refusal(`--cards: no card "${id}" in cards/`);
    if (!hit.ok)
      throw new Refusal(
        `--cards: ${id} is not valid: ${hit.problem ?? "bad id"}`,
      );
    // Built again, its branch could not be pushed over the one already there.
    if (
      !(await merged(at, id)) &&
      (await waitsOnOrigin(at.git, at.repo, at.base, id))
    )
      throw new Refusal(
        `--cards: card/${id} is already on origin, waiting to be merged. Merge its pull request, or delete that branch on origin to build the card again`,
      );
    out.push(hit.card);
  }
  return out;
}
