/**
 * Counts `node:fs/promises` calls in flight, so a fake-timer test can hold its clock while real file I/O is pending (the code under
 * test would otherwise see a step limit expire that no real clock reached). Use it from the test file:
 *   vi.mock("node:fs/promises", async (orig) => (await import("../../__tests__/fs-in-flight.js")).trackFs(await orig()));
 * See change: fix-recurring-flaky-tests (design D7).
 */
/** Captured before any fake timers are installed: a held fake clock would never end a delay of its own. */
const realSetTimeout = globalThis.setTimeout;

/** `delayMs`: extra real time per call (a slow disk). */
export const fsInFlight = { count: 0, delayMs: 0 };

type Fn = (...args: unknown[]) => unknown;

export function trackFs<T extends object>(actual: T): T {
  const track =
    (fn: Fn): Fn =>
    async (...args) => {
      fsInFlight.count++;
      try {
        if (fsInFlight.delayMs > 0) await new Promise<void>((r) => void realSetTimeout(r, fsInFlight.delayMs));
        return await fn(...args);
      } finally {
        fsInFlight.count--;
      }
    };
  return Object.fromEntries(Object.entries(actual).map(([k, v]) => [k, typeof v === "function" ? track(v as Fn) : v])) as T;
}
