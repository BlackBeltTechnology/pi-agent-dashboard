/**
 * L1 — the held-pane cap (pure policy): at most 3 scripted panes held out of view stay loaded; the longest held is evicted.
 * Tab-hidden holds never count; nothing is evicted while a pane is fullscreen.
 * See change: fix-mock-site-stability (design D2, test-plan #E1-#E5).
 */
import { describe, expect, it } from "vitest";
import { createHeldRegistry } from "../held-registry.ts";

describe("held registry", () => {
  it("E1 a 4th view hold evicts the longest held; t=2,3,4 stay", () => {
    const r = createHeldRegistry();
    for (const [id, t] of [["p1", 1], ["p2", 2], ["p3", 3]] as const) { r.hold(id, "view", t); expect(r.evict()).toBeNull(); }
    r.hold("p4", "view", 4);
    expect(r.evict()).toBe("p1");
    expect(r.evict()).toBeNull();
    expect(r.held()).toEqual(["p2", "p3", "p4"]);
  });

  it("E2 a 3rd view hold evicts nothing", () => {
    const r = createHeldRegistry();
    r.hold("p1", "view", 1); r.hold("p2", "view", 2); r.hold("p3", "view", 3);
    expect(r.evict()).toBeNull();
    expect(r.viewHeldCount).toBe(3);
  });

  it("E3 tab holds never count and are never evicted", () => {
    const r = createHeldRegistry();
    for (let i = 1; i <= 5; i++) r.hold(`p${i}`, "tab", i);
    expect(r.evict()).toBeNull();
    expect(r.viewHeldCount).toBe(0);
  });

  it("E4 nothing is evicted while fullscreen; after it ends the next view hold evicts the longest held", () => {
    const r = createHeldRegistry();
    r.hold("p1", "view", 1); r.hold("p2", "view", 2); r.hold("p3", "view", 3);
    r.setFullscreen(true);
    r.hold("p4", "view", 4);
    expect(r.evict()).toBeNull();
    r.setFullscreen(false);
    r.hold("p5", "view", 5);
    expect(r.evict()).toBe("p1");
  });

  it("E5 the cap counts held panes in any state (playing, paused, finished)", () => {
    const r = createHeldRegistry();
    r.hold("finished", "view", 1); r.hold("paused", "view", 2); r.hold("playing", "view", 3);
    r.hold("p4", "view", 4);
    expect(r.evict()).toBe("finished");
  });

  it("release forgets a pane; a re-hold restarts its held time; a tab hold replacing a view hold stops counting", () => {
    const r = createHeldRegistry();
    r.hold("p1", "view", 1); r.hold("p2", "view", 2); r.hold("p3", "view", 3);
    r.release("p1");
    r.hold("p1", "view", 9);
    r.hold("p4", "view", 10);
    expect(r.evict()).toBe("p2");
    r.hold("p3", "tab", 11);
    expect(r.viewHeldCount).toBe(2);
  });
});
