import { afterEach, describe, expect, it, vi } from "vitest";

import {
  EMPTY_SNAPSHOT,
  FULL_READ_EVERY,
  type KitEvent,
  watchRepo,
} from "./watch";

afterEach(() => {
  vi.useRealTimers();
});

function setup(marks: () => string) {
  vi.useFakeTimers();
  let reads = 0;
  const events: KitEvent[] = [];
  const watcher = watchRepo("/repo", (e) => events.push(e), {
    intervalMs: 100,
    fingerprint: () => Promise.resolve(marks()),
    read: () => {
      reads += 1;
      return Promise.resolve({ ...EMPTY_SNAPSHOT, events: [] });
    },
  });
  return { watcher, events, reads: () => reads };
}

describe("the kit watcher's fingerprint", () => {
  it("skips the full read while the fingerprint holds", async () => {
    const t = setup(() => "same");
    await t.watcher.ready;
    await vi.advanceTimersByTimeAsync(100 * 5);
    expect(t.reads()).toBe(1);
    expect(t.events).toHaveLength(1);
    await t.watcher.stop();
  });

  it("reads again as soon as the fingerprint changes", async () => {
    let mark = "a";
    const t = setup(() => mark);
    await t.watcher.ready;
    await vi.advanceTimersByTimeAsync(100);
    mark = "b";
    await vi.advanceTimersByTimeAsync(100);
    expect(t.reads()).toBe(2);
    await t.watcher.stop();
  });

  it("still reads in full every FULL_READ_EVERY ticks", async () => {
    const t = setup(() => "same");
    await t.watcher.ready;
    await vi.advanceTimersByTimeAsync(100 * FULL_READ_EVERY);
    expect(t.reads()).toBe(2);
    await t.watcher.stop();
  });
});
