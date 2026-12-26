import picomatch from "picomatch";

/**
 * What tells the agents how to behave. They read it from the card's own worktree, so a
 * card that changed it could change its own reviewer: the runner never builds one.
 */
const STEERS_AGENTS = [
  "**/.claude/**",
  "**/.claude",
  "**/CLAUDE.md",
  "**/CLAUDE.local.md",
  "**/AGENTS.md",
  "**/.mcp.json",
  "**/rachetari.json",
];

export const steersAgents = picomatch(STEERS_AGENTS, {
  dot: true,
  nocase: true,
  format: (p) => p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, ""),
});
