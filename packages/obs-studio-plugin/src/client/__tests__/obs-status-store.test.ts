/**
 * Shared OBS poller with fake timers: request bounds (#P2–#P4), visibility (#F9),
 * remount (#F10), mutation re-read (#F11), backoff (#X8), 403 kinds (#X9) and
 * authority gained (#X10). See change: add-app-bar-status-slot (D6, D10).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createObsStatusStore, type ObsStatusStore } from "../obs-status-store.js";

const LIVE = { scenes: ["Webcam"], current: "Webcam", recording: false, virtualCam: false };
const healthy = (id: string) => ({ id, mode: "attached", state: "healthy", live: LIVE });

function fakeDoc() {
  const listeners = new Set<() => void>();
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    set(v: "visible" | "hidden") {
      this.visibilityState = v;
      for (const fn of listeners) fn();
    },
  };
}

type Answer = { status?: number; body: unknown };

function harness(ids: string[], answer: (id: string) => Answer | Promise<Answer> = (id) => ({ body: healthy(id) })) {
  const calls: Array<{ at: number; path: string; method: string; body?: unknown }> = [];
  const t0 = Date.now();
  const inFlight = new Map<string, number>();
  let maxInFlight = 0;
  const doc = fakeDoc();
  const script = { answer };
  const store = createObsStatusStore({
    doc: doc as never,
    fetcher: async (path, init) => {
      const rest = path.slice("/api/plugins/obs-studio/".length);
      calls.push({ at: Date.now() - t0, path: rest, method: init?.method ?? "GET", ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      const n = (inFlight.get(rest) ?? 0) + 1;
      inFlight.set(rest, n);
      maxInFlight = Math.max(maxInFlight, n);
      try {
        const r: Answer =
          rest === "instances"
            ? { body: { instances: ids.map((id) => ({ id, mode: "attached", state: "healthy" })) } }
            : rest.endsWith("/live")
              ? await script.answer(rest.split("/")[0])
              : { body: { ok: true, result: {} } };
        return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
      } finally {
        inFlight.set(rest, (inFlight.get(rest) ?? 1) - 1);
      }
    },
  });
  const live = (id = ids[0]) => calls.filter((c) => c.path === `${id}/live`).map((c) => c.at);
  const lists = () => calls.filter((c) => c.path === "instances").map((c) => c.at);
  return { store, calls, doc, script, live, lists, maxInFlight: () => maxInFlight };
}

const mount = (store: ObsStatusStore) => store.subscribe(() => {});
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("request bounds", () => {
  it("#P2 two surfaces, one running instance, 30 s → at most 7 live requests, never 2 in flight", async () => {
    const h = harness(["obs"], async () => {
      await new Promise((r) => setTimeout(r, 300));
      return { body: healthy("obs") };
    });
    mount(h.store);
    mount(h.store);
    await advance(30_000);
    expect(h.live().length).toBeGreaterThanOrEqual(5);
    expect(h.live().length).toBeLessThanOrEqual(7);
    expect(h.maxInFlight()).toBe(1);
    expect(h.lists()).toHaveLength(1);
  });

  it("#P3 no OBS provisioned, 180 s → only the instance list, at most once per 60 s", async () => {
    const h = harness([]);
    mount(h.store);
    await advance(179_999);
    expect(h.lists()).toEqual([0, 60_000, 120_000]);
    expect(h.calls).toHaveLength(3);
  });

  it("#P4 OBS not running, 60 s → at most 5 live requests", async () => {
    const h = harness(["obs"], () => ({ body: { id: "obs", mode: "attached", state: "stopped" } }));
    mount(h.store);
    await advance(60_000);
    expect(h.live()).toEqual([0, 15_000, 30_000, 45_000, 60_000]);
    expect(h.store.getSnapshot().instances[0].state).toBe("stopped");
  });
});

describe("visibility and remount", () => {
  it("#F9 a hidden tab makes no request; polling resumes when visible", async () => {
    const h = harness(["obs"]);
    mount(h.store);
    await advance(12_000);
    h.doc.set("hidden");
    const before = h.calls.length;
    await advance(60_000);
    expect(h.calls).toHaveLength(before);
    h.doc.set("visible");
    await advance(0);
    expect(h.calls.length).toBeGreaterThan(before);
    const resumed = h.live().length;
    await advance(5_000);
    expect(h.live().length).toBe(resumed + 1);
  });

  it("flicking between tabs never beats the 5 s rhythm", async () => {
    const h = harness(["obs"]);
    mount(h.store);
    for (let i = 0; i < 10; i++) {
      await advance(200);
      h.doc.set("hidden");
      h.doc.set("visible");
    }
    expect(h.live()).toEqual([0]);
  });

  it("#F10 a remount inside 60 s reuses the instance list; after that it reads it again", async () => {
    const h = harness([]);
    const off = mount(h.store);
    await advance(0);
    off();
    await advance(10_000);
    const off2 = mount(h.store);
    await advance(0);
    expect(h.lists()).toHaveLength(1);
    off2();
    await advance(51_000);
    mount(h.store);
    await advance(0);
    expect(h.lists()).toHaveLength(2);
  });

  it("no surface mounted → no requests", async () => {
    const h = harness(["obs"]);
    mount(h.store)();
    await advance(120_000);
    expect(h.calls.length).toBeLessThanOrEqual(1);
  });
});

describe("#F11 a mutation re-reads once", () => {
  it("record toggle → one live request at once, then the 5 s rhythm", async () => {
    const h = harness(["obs"]);
    mount(h.store);
    await advance(7_000); // live at 0 and 5000
    const done = h.store.act("obs", "record", { on: true });
    await advance(0);
    expect(await done).toBeNull();
    expect(h.calls.find((c) => c.method === "POST")).toMatchObject({ path: "obs/record", body: { on: true } });
    expect(h.live()).toEqual([0, 5_000, 7_000]);
    await advance(5_000);
    expect(h.live()).toEqual([0, 5_000, 7_000, 12_000]);
  });

  it("a mutation during a running read is followed by a fresh read", async () => {
    let recording = false;
    const h = harness(["obs"], async () => {
      const body = { ...healthy("obs"), live: { ...LIVE, recording } };
      await new Promise((r) => setTimeout(r, 1_000));
      return { body };
    });
    mount(h.store);
    await advance(500); // the first read is in flight, answering "not recording"
    recording = true;
    void h.store.act("obs", "record", { on: true });
    await advance(2_000);
    expect(h.store.getSnapshot().instances[0].live?.recording).toBe(true);
    expect(h.maxInFlight()).toBe(1);
  });
});

describe("#X8 backoff per instance", () => {
  it.each<[string, Answer]>([
    ["HTTP 502", { status: 502, body: { error: "obs-unavailable" } }],
    ["a liveError body", { body: { id: "obs", mode: "attached", state: "healthy", liveError: "auth-failed" } }],
    ["HTTP 401", { status: 401, body: { error: "unauthorized" } }],
  ])("3 × %s → the next request 20 s later; a success restores 5 s", async (_name, bad) => {
    const h = harness(["obs", "desk"]);
    h.script.answer = (id) => (id === "obs" ? bad : { body: healthy(id) });
    mount(h.store);
    await advance(10_000);
    expect(h.live("obs")).toEqual([0, 5_000, 10_000]);
    await advance(19_000);
    expect(h.live("obs")).toHaveLength(3);
    expect(h.live("desk")).toHaveLength(6); // its own rhythm
    h.script.answer = (id) => ({ body: healthy(id) });
    await advance(1_000);
    expect(h.live("obs").at(-1)).toBe(30_000);
    await advance(5_000);
    expect(h.live("obs").at(-1)).toBe(35_000);
  });

  it("the last live data survives a single failure, and is dropped once the failures persist", async () => {
    const h = harness(["obs"]);
    mount(h.store);
    await advance(1);
    h.script.answer = () => ({ status: 502, body: {} });
    await advance(5_000);
    expect(h.store.getSnapshot().instances[0].live).toEqual(LIVE);
    await advance(10_000);
    expect(h.store.getSnapshot().instances[0]).toMatchObject({ liveError: "http-502" });
    expect(h.store.getSnapshot().instances[0].live).toBeUndefined();
  });
});

describe("#X9 403 kinds", () => {
  it.each(["insufficient_scope", "operate_required"])("%s → observer: only the instance list from then on", async (error) => {
    const h = harness(["obs", "desk"], () => ({ status: 403, body: { error } }));
    mount(h.store);
    await advance(0);
    const atFirst = h.live("obs").length + h.live("desk").length;
    await advance(59_000);
    expect(h.live("obs").length + h.live("desk").length).toBe(atFirst);
    expect(h.store.getSnapshot()).toMatchObject({ observer: true, instances: [{ id: "obs", state: "healthy" }, { id: "desk" }] });
    expect(h.store.getSnapshot().instances[0].live).toBeUndefined();
    await advance(1_000);
    expect(h.lists()).toEqual([0, 60_000]);
  });

  it("network_not_allowed is an ordinary error and is retried", async () => {
    const h = harness(["obs"], () => ({ status: 403, body: { error: "network_not_allowed" } }));
    mount(h.store);
    await advance(5_000);
    expect(h.live()).toEqual([0, 5_000]);
    expect(h.store.getSnapshot().observer).toBe(false);
  });
});

describe("#X10 authority gained", () => {
  it("the shell reconnects and live answers 200 → polling resumes", async () => {
    const h = harness(["obs"], () => ({ status: 403, body: { error: "operate_required" } }));
    mount(h.store);
    await advance(10_000);
    h.store.connection("connected"); // unchanged: no retry
    await advance(5_000);
    expect(h.live()).toEqual([0]);
    h.script.answer = (id) => ({ body: healthy(id) });
    h.store.connection("disconnected");
    h.store.connection("connected");
    h.store.connection("connected"); // the second surface reports the same change
    await advance(0);
    expect(h.live()).toEqual([0, 15_000]);
    expect(h.store.getSnapshot()).toMatchObject({ observer: false, instances: [{ live: LIVE }] });
    await advance(5_000);
    expect(h.live().at(-1)).toBe(20_000);
  });
});
