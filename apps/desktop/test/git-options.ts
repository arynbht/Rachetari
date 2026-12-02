// How every fixture runs git. These calls are synchronous: they block the test
// worker, so Vitest's own timeout can't fire until git returns. The limit here
// is what ends a stalled git; it sits under the 30 s test timeout.
const FIXTURE_GIT_LIMIT_MS = 20_000;

/** Spawn options for a fixture's git: a limit, no prompts, no console window. */
export function gitOptions() {
  return {
    timeout: FIXTURE_GIT_LIMIT_MS,
    windowsHide: true,
    // Read at call time: tests change process.env.
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GCM_INTERACTIVE: "never",
    },
  };
}
