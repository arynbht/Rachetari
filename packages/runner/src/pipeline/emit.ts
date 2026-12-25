import type { RunEvent } from "./types.js";

/** Sends one event to the run's listener. A listener that throws never breaks a run. */
export function emitSafely(
  listener: ((event: RunEvent) => void) | undefined,
  event: RunEvent,
): void {
  try {
    listener?.(event);
  } catch {
    return;
  }
}
