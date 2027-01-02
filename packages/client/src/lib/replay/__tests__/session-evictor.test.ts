import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSessionEvictor,
  DEFAULT_MAX_RETAINED_SESSIONS,
  DEFAULT_UNSELECTED_TTL_MS,
} from "../session-evictor.js";

describe("createSessionEvictor", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("evicts unselected sessions after ttlMs", () => {
    const evicted: string[] = [];
    const evictor = createSessionEvictor({
      maxRetained: DEFAULT_MAX_RETAINED_SESSIONS,
      ttlMs: DEFAULT_UNSELECTED_TTL_MS,
      isPinned: () => false,
      onEvict: (id) => evicted.push(id),
    });

    evictor.setActive("s1");
    evictor.track("s1");
    evictor.setActive("s2");
    evictor.track("s2");

    vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS - 1);
    expect(evicted).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(evicted).toEqual(["s1"]);

    // Active session s2 is not evicted even after another full TTL.
    vi.advanceTimersByTime(DEFAULT_UNSELECTED_TTL_MS * 2);
    expect(evicted).toEqual(["s1"]);
    evictor.dispose();
  });

  it("enforces maxRetained in MRU order and skips pinned sessions", () => {
    const evicted: string[] = [];
    const pinned = new Set<string>(["s1"]);
    const evictor = createSessionEvictor({
      maxRetained: 3,
      ttlMs: 60_000,
      isPinned: (id) => pinned.has(id),
      onEvict: (id) => evicted.push(id),
    });

    for (const id of ["s1", "s2", "s3", "s4"]) {
      evictor.setActive(id);
      evictor.track(id);
    }
    // s1 is outside the last 3 ([s2, s3, s4]) but pinned; s2..s4 are all kept.
    expect(evicted).toEqual([]);

    // Adding s5 puts both s1 (pinned) and s2 (unpinned) outside the last 3 ([s3, s4, s5]).
    evictor.setActive("s5");
    evictor.track("s5");
    expect(evicted).toEqual(["s2"]);

    // Unpinning s1 and calling sweep() immediately evicts s1 since it is outside the last 3.
    pinned.delete("s1");
    evictor.sweep();
    expect(evicted).toEqual(["s2", "s1"]);
    evictor.dispose();
  });

  it("cancels pending TTL when a session becomes active again", () => {
    const evicted: string[] = [];
    const evictor = createSessionEvictor({
      maxRetained: 5,
      ttlMs: 1000,
      isPinned: () => false,
      onEvict: (id) => evicted.push(id),
    });

    evictor.setActive("s1");
    evictor.track("s1");
    evictor.setActive("s2");
    evictor.track("s2");

    vi.advanceTimersByTime(500);
    evictor.setActive("s1");
    vi.advanceTimersByTime(1000);
    // s2 expired after 1000ms, s1 stayed active and was not evicted.
    expect(evicted).toEqual(["s2"]);
    evictor.dispose();
  });

  it("forget removes tracking without calling onEvict, and dispose clears timers", () => {
    const evicted: string[] = [];
    const evictor = createSessionEvictor({
      maxRetained: 5,
      ttlMs: 1000,
      isPinned: () => false,
      onEvict: (id) => evicted.push(id),
    });

    evictor.setActive("s1");
    evictor.track("s1");
    evictor.setActive("s2");
    evictor.track("s2");
    evictor.forget("s1");

    vi.advanceTimersByTime(2000);
    expect(evicted).toEqual([]);

    evictor.track("s3");
    evictor.dispose();
    vi.advanceTimersByTime(2000);
    expect(evicted).toEqual([]);
  });
});
