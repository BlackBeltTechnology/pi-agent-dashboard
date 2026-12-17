// GENERIC idle mount queue (framework-free): lazy pane documents that come near mount ONE per idle slot, nearest to the
// viewport centre first (distance read at slot time), priority entries (a reference target) first. Slots come from
// `requestIdleCallback({timeout: 300})`, else `setTimeout(…, 50)`; tests inject their own scheduler.
// See change: fix-mock-site-stability (design D6).

type Schedule = (fn: () => void) => void;

export interface MountQueue {
  /** Queue a mount; returns a cancel. `distance` is read when a slot runs. */
  enqueue(distance: () => number, mount: () => void, priority?: boolean): () => void;
}

const idleSlot: Schedule = (fn) => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === "function") ric(fn, { timeout: 300 });
  else setTimeout(fn, 50);
};

export function createMountQueue(schedule: Schedule = idleSlot): MountQueue {
  type Entry = { distance: () => number; mount: () => void; priority: boolean };
  const q = new Set<Entry>();
  let armed = false;
  const slot = () => {
    armed = false;
    let best: Entry | null = null;
    let bestD = Infinity;
    for (const e of q) {
      const d = e.distance();
      if (!best || (e.priority && !best.priority) || (e.priority === best.priority && d < bestD)) { best = e; bestD = d; }
    }
    if (!best) return;
    q.delete(best);
    try { best.mount(); } finally { arm(); }
  };
  const arm = () => { if (!armed && q.size) { armed = true; schedule(slot); } };
  return {
    enqueue(distance, mount, priority = false) {
      const e: Entry = { distance, mount, priority };
      q.add(e);
      arm();
      return () => { q.delete(e); };
    },
  };
}
