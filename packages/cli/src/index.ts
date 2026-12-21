// @arynbht/rachetari (CLI)
// commander-based CLI over the engine.
export const PACKAGE = "@arynbht/rachetari" as const;

export { buildProgram, run } from "./cli.js";
export { runCheckCard, renderCheck } from "./commands/check-card.js";
export { runRun, type RunEnv, type RunFlags } from "./commands/run.js";
export { createRealRunEnv } from "./commands/run-real.js";
