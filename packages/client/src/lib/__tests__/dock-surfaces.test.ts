/**
 * Per-session dock surface store (`dock-surfaces`): identity, arrival order, TTL clamp and visible-time
 * counting, plugin rate limit + mute, declaration settling, known-session sweep, throwing storage.
 * Test-plan #E2, #E3, #E6, #E7, #E8, #E13, #E14, #X8.
 * See change: move-canvas-server-chip-to-dock-lane (tasks 4.1, 4.6–4.10, 4.12–4.14).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDockSurfaceStore,
  DOCK_SURFACE_DISMISSED_PREFIX,
  type DockSurfaceRequest,
  SETTLED_DECLARATIONS_CAP,
} from "../util/dock-surfaces.js";

let clock = 0;
const now = () => clock;
const make = () => createDockSurfaceStore({ now });
const plugin = (over: Partial<DockSurfaceRequest> = {}): DockSurfaceRequest => ({
  sessionId: "A",
  source: "plugin:p",
  key: "k1",
  title: "Plugin row",
  ...over,
});
const host = (over: Partial<DockSurfaceRequest> = {}): DockSurfaceRequest => ({
  sessionId: "A",
  source: "host:preview",
  key: "preview:4620",
  title: "KeyConnect admin mock",
  settleId: "d1",
  ...over,
});

beforeEach(() => {
  clock = 0;
  localStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

describe("dock-surfaces store", () => {
  it("E2: clamps the time limit to 5 000–60 000 ms; absent means none", () => {
    const cases: Array<[number | undefined, number | null]> = [
      [1_000, 5_000],
      [4_999, 5_000],
      [5_000, 5_000],
      [60_000, 60_000],
      [60_001, 60_000],
      [undefined, null],
    ];
    for (const [ttlMs, expected] of cases) {
      const store = make();
      store.request(plugin({ ttlMs }));
      expect(store.list("A")[0]?.ttlMs).toBe(expected);
      expect(store.list("A")[0]?.remainingMs).toBe(expected);
    }
  });

  it("E3: accepts 1- and 64-char keys; refuses 65 chars, empty and `a/b` with a no-op end", () => {
    for (const key of ["a", "k".repeat(64)]) {
      const store = make();
      store.request(plugin({ key }));
      expect(store.list("A")).toHaveLength(1);
    }
    for (const key of ["k".repeat(65), "", "a/b"]) {
      const store = make();
      const end = store.request(plugin({ key }));
      expect(store.list("A")).toHaveLength(0);
      expect(() => end()).not.toThrow();
      expect(localStorage.length).toBe(0);
    }
  });

  it("orders newest first, one surface per source; a new key ends the source's previous one", () => {
    const store = make();
    store.request(host());
    store.request(plugin({ source: "plugin:q", key: "q1" }));
    expect(store.list("A").map((s) => s.source)).toEqual(["plugin:q", "host:preview"]);
    clock = 40_000;
    store.request(plugin({ source: "plugin:q", key: "q2" }));
    expect(store.list("A").map((s) => s.key)).toEqual(["q2", "preview:4620"]);
  });

  it("same key replaces in place with the new title and keeps its arrival position", () => {
    const store = make();
    store.request(host());
    store.request(plugin());
    store.request(host({ title: "Renamed" }));
    expect(store.list("A").map((s) => s.title)).toEqual(["Plugin row", "Renamed"]);
    expect(store.list("A")).toHaveLength(2);
  });

  it("E6: a plugin key equal to a host key never touches the host surface", () => {
    const store = make();
    store.request(host());
    store.request(plugin({ key: "preview:4620" }));
    expect(store.list("A")).toHaveLength(2);
    store.dismiss("A", "plugin:p|preview:4620");
    expect(store.list("A").map((s) => s.id)).toEqual(["host:preview|preview:4620"]);
    expect(store.isSettled("A", "d1")).toBe(false);
  });

  it("E7: 30 s per-plugin-per-session limit on new keys; same-key updates and refusals do not count", () => {
    const store = make();
    store.request(plugin({ key: "k0" })); // t=0 accepted
    clock = 5_000;
    store.request(plugin({ key: "k0", title: "Updated" }));
    expect(store.list("A")[0]?.title).toBe("Updated");
    clock = 20_000;
    store.request(plugin({ key: "k-refused" }));
    expect(store.list("A")[0]?.key).toBe("k0");
    clock = 29_999;
    store.request(plugin({ key: "k1" }));
    expect(store.list("A")[0]?.key).toBe("k0");
    clock = 30_000;
    store.request(plugin({ key: "k1" }));
    expect(store.list("A")[0]?.key).toBe("k1");
    // Another session is its own window.
    store.request(plugin({ sessionId: "B", key: "k2" }));
    expect(store.list("B")).toHaveLength(1);
  });

  it("E8: a close mutes the plugin for 10 minutes and calls onDismiss once; other plugins are unaffected", () => {
    const store = make();
    const onDismiss = vi.fn();
    store.request(plugin({ onDismiss }));
    store.dismiss("A", "plugin:p|k1");
    expect(onDismiss).toHaveBeenCalledTimes(1);
    clock = 1_000;
    store.request(plugin({ source: "plugin:q", key: "q1" }));
    expect(store.list("A").map((s) => s.source)).toEqual(["plugin:q"]);
    clock = 9 * 60_000 + 59_999;
    store.request(plugin({ key: "k2" }));
    expect(store.list("A").some((s) => s.source === "plugin:p")).toBe(false);
    clock = 10 * 60_000;
    store.request(plugin({ key: "k3" }));
    expect(store.list("A").some((s) => s.key === "k3")).toBe(true);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("a throwing onDismiss is caught and warned; the plugin is still muted", () => {
    const store = make();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    store.request(plugin({ onDismiss: () => { throw new Error("boom"); } }));
    expect(() => store.dismiss("A", "plugin:p|k1")).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("plugin p"), expect.any(Error));
    expect(store.isMuted("A", "p")).toBe(true);
  });

  it("a host close settles the declaration; a settled declaration never surfaces again; a new one does", () => {
    const store = make();
    store.request(host());
    store.dismiss("A", "host:preview|preview:4620");
    expect(store.isSettled("A", "d1")).toBe(true);
    store.request(host());
    expect(store.list("A")).toHaveLength(0);
    // Survives a reload (a fresh store reading the same storage).
    const reloaded = make();
    reloaded.request(host());
    expect(reloaded.list("A")).toHaveLength(0);
    reloaded.request(host({ settleId: "d2" }));
    expect(reloaded.list("A")).toHaveLength(1);
  });

  it("keeps the last 20 settled ids per session; the 21st evicts the oldest only", () => {
    const store = make();
    for (let i = 1; i <= SETTLED_DECLARATIONS_CAP + 1; i++) store.settle("A", `d${i}`);
    expect(store.isSettled("A", "d1")).toBe(false);
    expect(store.isSettled("A", "d2")).toBe(true);
    expect(store.isSettled("A", `d${SETTLED_DECLARATIONS_CAP + 1}`)).toBe(true);
  });

  it("consume counts visible time and ends the surface at zero", () => {
    const store = make();
    store.request(plugin({ ttlMs: 5_000 }));
    store.consume("A", "plugin:p|k1", 4_000);
    expect(store.list("A")[0]?.remainingMs).toBe(1_000);
    store.consume("A", "plugin:p|k1", 1_000);
    expect(store.list("A")).toHaveLength(0);
  });

  it("E13: auto-hide off ignores every time limit (no remaining time, never ends)", () => {
    const store = make();
    store.setAutoHide(false);
    store.request(plugin({ ttlMs: 5_000 }));
    for (let i = 0; i < 60; i++) store.consume("A", "plugin:p|k1", 1_000);
    expect(store.list("A")).toHaveLength(1);
    expect(store.list("A")[0]?.remainingMs).toBeNull();
  });

  it("E14: unknown sessions are refused and their stored records swept on load; known ones kept", () => {
    localStorage.setItem(`${DOCK_SURFACE_DISMISSED_PREFIX}A`, JSON.stringify({ settled: ["d1"], mutedUntil: {} }));
    localStorage.setItem(`${DOCK_SURFACE_DISMISSED_PREFIX}Z`, JSON.stringify({ settled: ["dz"], mutedUntil: {} }));
    const store = make();
    store.setKnownSessions(["A"]);
    store.request(plugin({ sessionId: "Z" }));
    expect(store.list("Z")).toHaveLength(0);
    expect(localStorage.getItem(`${DOCK_SURFACE_DISMISSED_PREFIX}Z`)).toBeNull();
    expect(localStorage.getItem(`${DOCK_SURFACE_DISMISSED_PREFIX}A`)).not.toBeNull();
    expect(store.isSettled("A", "d1")).toBe(true);
  });

  it("X8: throwing storage never throws; the close is held in memory for the page", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("denied", "SecurityError");
    });
    const store = make();
    expect(() => store.request(host())).not.toThrow();
    expect(store.list("A")).toHaveLength(1);
    expect(() => store.dismiss("A", "host:preview|preview:4620")).not.toThrow();
    store.request(host());
    expect(store.list("A")).toHaveLength(0);
    expect(() => make().request(host())).not.toThrow();
  });

  it("an end function removes only its own surface", () => {
    const store = make();
    const end = store.request(plugin());
    store.request(host());
    end();
    expect(store.list("A").map((s) => s.source)).toEqual(["host:preview"]);
  });
});
