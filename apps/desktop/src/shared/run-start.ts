// Starting a run from the shell: a plan first, then a second click that starts
// exactly that plan. The shell runs Rachetari's own command for both, so a run
// started here is the one `rachetari run` starts in a terminal.
import { z } from "zod";

export const RunPlanRequest = z.object({
  repoPath: z.string().min(1),
  /** Carry the saved run on, instead of starting the approved cards afresh. */
  resume: z.boolean(),
});
export type RunPlanRequest = z.infer<typeof RunPlanRequest>;

export const PlannedRunCard = z.object({
  id: z.string(),
  title: z.string(),
  /** How it's delivered once it passes: merged by the runner, or a PR for you. */
  delivers: z.enum(["merge", "pr"]),
  /** Cards in this run it waits for. */
  after: z.array(z.string()),
  /** What the check before the run found wrong with it, or null. */
  problem: z.string().nullable(),
  /** It carries on from its branch with your answer. */
  answered: z.boolean(),
});
export type PlannedRunCard = z.infer<typeof PlannedRunCard>;

export const RunPlan = z.object({
  /** Names exactly this plan; a start with another plan's mark is refused. */
  mark: z.string(),
  resume: z.boolean(),
  base: z.string(),
  cards: z.array(PlannedRunCard),
  /** Cards left out, and why. */
  skipped: z.array(z.object({ card: z.string(), reason: z.string() })),
  /** Cards that still wait for an answer, so they stay held. */
  waiting: z.array(z.string()),
  /** Cards whose question a fresh start would drop, with their work. */
  drops: z.array(z.string()),
  /** Other things to know, such as an out-of-date role file. */
  notes: z.array(z.string()),
  /** Why nothing can start just now, or null. */
  blocked: z.string().nullable(),
});
export type RunPlan = z.infer<typeof RunPlan>;

const No = z.object({ ok: z.literal(false), reason: z.string() });

export const RunPlanResult = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), plan: RunPlan }),
  No,
]);
export type RunPlanResult = z.infer<typeof RunPlanResult>;

export const RunStartRequest = RunPlanRequest.extend({ mark: z.string() });
export type RunStartRequest = z.infer<typeof RunStartRequest>;

export const RunStartResult = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  // The plan is another one by now: here it is, to read before starting it.
  No.extend({ plan: RunPlan.optional() }),
]);
export type RunStartResult = z.infer<typeof RunStartResult>;

export const RunStopRequest = z.object({ repoPath: z.string().min(1) });
export const RunStopResult = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true) }),
  No,
]);
export type RunStopResult = z.infer<typeof RunStopResult>;
