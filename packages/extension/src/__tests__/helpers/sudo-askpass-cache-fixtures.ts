/**
 * Fixtures for the sudo-askpass password-cache suites: the per-test `h` (a live binding reassigned by
 * `setupCacheHarness()`'s hooks, with the helper installed and tool "A" started), `entry` (operator answers a
 * modal), `hit` (answered from the cache with no modal), `cached` and `lastCacheFrame`. Shared by
 * `sudo-askpass-cache.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-15).
 */
import { afterEach, beforeEach, expect, vi } from "vitest";
import { createHarness, type Harness, pollUntil } from "../sudo-askpass-harness.js";

export let h: Harness;

/** Call once at module level of a test file. */
export function setupCacheHarness(): void {
  beforeEach(async () => {
    h = createHarness();
    await h.install();
    h.startTool("A", "sudo true");
  });
  afterEach(() => {
    vi.useRealTimers();
    h.dispose();
  });
}

/** The operator is asked for helper invocation `pid`; answers `pw`. */
export async function entry(pid: number, pw: string): Promise<void> {
  const before = h.requests().length;
  const reply = h.ask("[sudo] password: ", pid);
  await pollUntil(() => h.requests().length === before + 1, "modal request");
  h.respond(h.requests()[before].callId, pw);
  expect(await reply).toEqual({ ok: true, password: pw });
}

/** Helper invocation answered from the cache with no modal. */
export async function hit(pid: number, pw: string): Promise<void> {
  const before = h.requests().length;
  expect(await h.ask("[sudo] password: ", pid)).toEqual({ ok: true, password: pw });
  expect(h.requests().length).toBe(before);
}

export const cached = (): string | undefined => h.ctl.debug.cacheBuffer()?.toString("utf8");
export const lastCacheFrame = (): number | null | undefined => h.cacheFrames().at(-1)?.expiresAt;
