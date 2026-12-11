import { describe, expect, it, vi } from "vitest";
import { createLoadRetry, LOAD_RETRY_DELAYS_MS } from "../load-retry.js";

function harness(alive = true) {
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const load = vi.fn();
  const r = createLoadRetry({
    load,
    isAlive: () => alive,
    setTimer: (fn, ms) => (timers.push({ fn, ms }), timers.length),
    clearTimer: () => {},
  });
  return { r, load, timers };
}

describe("createLoadRetry", () => {
  it("ignores aborted navigations and subframe failures", () => {
    const { r, timers } = harness();
    expect(r.onFailLoad(-3, true)).toBe(false);
    expect(r.onFailLoad(-102, false)).toBe(false);
    expect(timers).toHaveLength(0);
  });

  it("retries a main-frame failure with backoff, then gives up", () => {
    const { r, load, timers } = harness();
    for (const ms of LOAD_RETRY_DELAYS_MS) {
      expect(r.onFailLoad(-102, true)).toBe(true);
      expect(timers.at(-1)?.ms).toBe(ms);
      timers.at(-1)?.fn();
    }
    expect(load).toHaveBeenCalledTimes(LOAD_RETRY_DELAYS_MS.length);
    expect(r.onFailLoad(-102, true)).toBe(false);
  });

  it("resets the backoff after a successful load", () => {
    const { r, timers } = harness();
    r.onFailLoad(-102, true);
    timers.at(-1)?.fn();
    r.onLoaded();
    r.onFailLoad(-102, true);
    expect(timers.at(-1)?.ms).toBe(LOAD_RETRY_DELAYS_MS[0]);
  });

  it("does not load into a destroyed window", () => {
    const { r, load, timers } = harness(false);
    r.onFailLoad(-102, true);
    timers.at(-1)?.fn();
    expect(load).not.toHaveBeenCalled();
  });
});
