// The runner's current or last run, as Now and Tasks show it. Read from
// .rachetari/run.json and .rachetari/events.ndjson (see main/kit/run.ts).
import { z } from "zod";

export const RunStep = z.enum([
  "waiting",
  "building",
  "checks",
  "review",
  "merging",
  "merged",
  "pr",
  "held",
  "stopped",
  "done",
]);
export type RunStep = z.infer<typeof RunStep>;

/** One thing that happened to a card, for its story on Now. */
export const RunMoment = z.object({
  text: z.string(),
  at: z.string().nullable(),
  /** `now` is what's happening; `bad` sent the card back or stopped it. */
  mark: z.enum(["ok", "bad", "now"]),
});
export type RunMoment = z.infer<typeof RunMoment>;

export const RunCard = z.object({
  id: z.string(),
  title: z.string(),
  step: RunStep,
  /** The step in words: "Building", "Fixing", "Waiting for T-0057". */
  label: z.string(),
  /** Why the runner held or stopped it: its reason code and its own words. */
  held: z
    .object({
      reason: z.string(),
      detail: z.string(),
      /** Resuming the run tries it again by itself. */
      resumes: z.boolean().optional(),
    })
    .nullable(),
  /** The card ids it waits for, as the run has them. */
  dependsOn: z.array(z.string()),
  prUrl: z.string().nullable(),
  /** What its agents have cost so far, or null before the first one ends. */
  costUsd: z.number().nullable(),
  last: z.object({ at: z.string().nullable(), text: z.string() }).nullable(),
  /** What the owner wrote after "Answer:" in questions.md, on a builder's question. */
  answer: z.string().nullable().optional(),
  /** What has happened to it, oldest first. The reader always sets it. */
  story: z.array(RunMoment).optional(),
});
export type RunCard = z.infer<typeof RunCard>;

export const RunView = z.object({
  runId: z.string(),
  /**
   * What run.json says: "running", "stopped", "complete" or "unknown". A crash
   * leaves "running" behind, so show it with `lastEventAt`, never on its own.
   */
  status: z.string(),
  stopReason: z.string().nullable(),
  startedAt: z.string().nullable(),
  lastEventAt: z.string().nullable(),
  /** Cards merged or opened as a PR, and their changed lines. */
  delivered: z.number(),
  lines: z.number(),
  costUsd: z.number(),
  cards: z.array(RunCard),
});
export type RunView = z.infer<typeof RunView>;
