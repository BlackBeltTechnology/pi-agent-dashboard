/**
 * L1 — lazy pane documents mount one per idle slot, nearest to the viewport centre first, priority entries first.
 * See change: fix-mock-site-stability (design D6, test-plan #E11-#E13).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMountQueue } from "../mount-queue.ts";

/** An injected scheduler: slots run only when the test says so. */
function slots() {
  const q: (() => void)[] = [];
  return { schedule: (fn: () => void) => { q.push(fn); }, run: () => q.shift()?.(), get pending() { return q.length; } };
}

describe("mount queue", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("E11 three idle slots mount 100, 400, 900: one per slot", () => {
    const s = slots();
    const mq = createMountQueue(s.schedule);
    const order: number[] = [];
    for (const d of [900, 100, 400]) mq.enqueue(() => d, () => order.push(d));
    s.run();
    expect(order).toEqual([100]);
    s.run();
    expect(order).toEqual([100, 400]);
    s.run();
    expect(order).toEqual([100, 400, 900]);
    expect(s.pending).toBe(0);
  });

  it("E12 a priority entry mounts first, however far", () => {
    const s = slots();
    const mq = createMountQueue(s.schedule);
    const order: string[] = [];
    mq.enqueue(() => 100, () => order.push("near1"));
    mq.enqueue(() => 200, () => order.push("near2"));
    mq.enqueue(() => 3000, () => order.push("ref"), true);
    s.run();
    expect(order).toEqual(["ref"]);
  });

  it("E13 without requestIdleCallback a 50 ms timeout runs one mount per call", () => {
    vi.useFakeTimers();
    expect((globalThis as { requestIdleCallback?: unknown }).requestIdleCallback).toBeUndefined();
    const spy = vi.spyOn(globalThis, "setTimeout");
    const mq = createMountQueue();
    const order: number[] = [];
    mq.enqueue(() => 2, () => order.push(2));
    mq.enqueue(() => 1, () => order.push(1));
    expect(spy).toHaveBeenCalledWith(expect.any(Function), 50);
    vi.advanceTimersByTime(50);
    expect(order).toEqual([1]);
    vi.advanceTimersByTime(50);
    expect(order).toEqual([1, 2]);
    spy.mockRestore();
  });

  it("a cancelled entry never mounts", () => {
    const s = slots();
    const mq = createMountQueue(s.schedule);
    const order: number[] = [];
    const cancel = mq.enqueue(() => 1, () => order.push(1));
    mq.enqueue(() => 2, () => order.push(2));
    cancel();
    s.run(); s.run();
    expect(order).toEqual([2]);
  });
});
