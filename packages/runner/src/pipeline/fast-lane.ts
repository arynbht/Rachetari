import { join } from "node:path";

import type { GitRunner } from "../preflight/types.js";
import type { CardRunInput, Gate, PipelineDeps, RoleModel } from "./types.js";

/** The fast lane's size: past this many changed lines or files, a fast card goes to the owner. */
export const FAST_LANE = { lines: 50, files: 2 };

/**
 * A diff this small gets a lighter reviewer, unless rachetari.json names a reviewer model:
 * a high-effort review of a few lines costs more than it finds (evaluation 2026-12-21).
 */
export const SMALL_DIFF_LINES = 50;
export const SMALL_REVIEWER: RoleModel = { model: "sonnet", effort: "medium" };

export interface DiffSize {
  lines: number;
  files: number;
}

/** Lines and files the card changed since `base`, without its own card file. */
export async function diffSize(
  git: GitRunner,
  cwd: string,
  base: string,
  cardPath: string,
): Promise<DiffSize> {
  const d = await git.run(["diff", "--numstat", `${base}...HEAD`], cwd);
  if (d.code !== 0) return { lines: Infinity, files: Infinity };
  const rows = d.stdout
    .split(/\r?\n/)
    .map((l) => l.split("\t"))
    .filter((c) => c.length >= 3 && c[2] !== cardPath);
  const lines = rows.reduce(
    (n, row) => n + (Number(row[0]) || 0) + (Number(row[1]) || 0),
    0,
  );
  return { lines, files: rows.length };
}

export const LEFT_FAST_LANE = "left the fast lane";

/**
 * A fast card past the fast-lane size becomes the owner's: it is still reviewed, then
 * delivered as a PR. Returns the gate to deliver with, and the note saying why.
 */
export function fastLaneGate(
  input: { fast?: CardRunInput["fast"] | undefined; gate: Gate },
  size: DiffSize,
): { gate: Gate; note?: string } {
  if (
    !input.fast ||
    input.gate !== "low" ||
    (size.lines <= FAST_LANE.lines && size.files <= FAST_LANE.files)
  )
    return { gate: input.gate };
  return {
    gate: "needs-you",
    note: `${LEFT_FAST_LANE}: ${size.lines} lines in ${size.files} files (the fast lane takes up to ${FAST_LANE.lines} lines in ${FAST_LANE.files} files), so it is a PR for the owner`,
  };
}

/** The reviewer for a diff of this size: the lighter one for a small diff. */
export function sizedReviewer(size: DiffSize): RoleModel | undefined {
  return size.lines <= SMALL_DIFF_LINES ? SMALL_REVIEWER : undefined;
}

/**
 * Commits a fast-lane card as the card branch's first commit, so the builder reads it from
 * its worktree and nothing lands on the base before the card is delivered. Returns why it
 * failed, or undefined.
 */
export async function seedFastCard(
  deps: Pick<PipelineDeps, "fs" | "git">,
  input: Pick<CardRunInput, "fast" | "cardPath" | "cardId">,
  cwd: string,
): Promise<string | undefined> {
  if (!input.fast) return undefined;
  if (!deps.fs.writeText) return "the fast lane needs a writable file system";
  await deps.fs.writeText(join(cwd, input.cardPath), input.fast.cardText);
  for (const args of [
    ["add", "--", input.cardPath],
    ["commit", "-m", `card ${input.cardId}: fast-lane card`],
  ]) {
    const r = await deps.git.run(args, cwd);
    if (r.code !== 0)
      return `fast-lane card: git ${args[0]} failed: ${r.stderr.trim().slice(0, 200)}`;
  }
  return undefined;
}
