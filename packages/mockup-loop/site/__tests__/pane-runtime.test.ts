// @vitest-environment jsdom
/**
 * L1 — the pane loop's rewind path: only `Rewind` replays; any other throw is a counted
 * failure; a failing replay stops the gate and counts once.
 * See change: mock-player-step-controls (test-plan E16, X2).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Health, type LoopContext, playLoop, startPane } from "../pane-runtime.ts";
import type { ScriptStep } from "../script.ts";
import { Rewind } from "../step-gate.ts";

// jsdom has no CSS.escape (the runner uses it for test ids).
globalThis.CSS ??= { escape: (v: string) => v } as typeof CSS;

const steps: ScriptStep[] = [
  { say: "one", target: "s1", act: "click", timeout: 200 },
  { say: "two", target: "s2", act: "click", timeout: 200 },
  { say: "three", target: "s3", act: "click", timeout: 200 },
];
const mount = () => { document.body.innerHTML = `<button data-testid="s1"></button><button data-testid="s2"></button><button data-testid="s3"></button>`; };

function ctx(wait: (k: number) => Promise<void>, reset: () => Promise<void>) {
  const health: Health = { completed: 0, failed: 0, errors: [] };
  const c: LoopContext = {
    spec: "m/1/proposed", n: 1, gate: { wait: vi.fn(wait), stop: vi.fn() }, overlay: null, fast: true, hold: false,
    stopOnFail: true, reset: vi.fn(reset), health, post: vi.fn(),
  };
  return c;
}

describe("playLoop rewind handling", () => {
  it("Rewind → remount + replay, continue from the landing step; Error → counted failure (E16)", async () => {
    mount();
    let thrown = false;
    const rw = ctx(async (k) => { if (k === 2 && !thrown) { thrown = true; throw new Rewind(1); } }, async () => mount());
    expect(await playLoop(document, steps, rw)).toEqual({ ok: true });
    expect(rw.reset).toHaveBeenCalledTimes(1);
    expect((rw.gate.wait as ReturnType<typeof vi.fn>).mock.calls.map((a) => a[0])).toEqual([0, 1, 2, 1, 2, 3]);
    expect(rw.health).toMatchObject({ completed: 1, failed: 0 });

    mount();
    const err = ctx(async (k) => { if (k === 1) throw new Error("boom"); }, async () => mount());
    expect(await playLoop(document, steps, err)).toEqual({ ok: false, error: "boom" });
    expect(err.reset).not.toHaveBeenCalled();
    expect(err.health).toMatchObject({ completed: 0, failed: 1 });
    expect(err.gate.stop).toHaveBeenCalledTimes(1);
  });

  it("a failing replay stops the gate, counts one failed loop, posts mkHealth once (X2)", async () => {
    mount();
    const c = ctx(async (k) => { if (k === 2) throw new Rewind(1); }, async () => { document.body.innerHTML = ""; });
    const r = await playLoop(document, steps, c);
    expect(r.ok).toBe(false);
    expect(c.gate.stop).toHaveBeenCalledTimes(1);
    expect(c.health).toMatchObject({ completed: 0, failed: 1 });
    // mkAt (seek-bar position) posts are separate; health is reported once.
    expect(vi.mocked(c.post).mock.calls.filter(([m]) => "mkHealth" in (m as object))).toHaveLength(1);
    expect(c.post).toHaveBeenCalledWith(expect.objectContaining({ mkHealth: "m/1/proposed", failed: 1 }));
  });
});

// redesign-settings-ux-and-onboarding (test-plan E6-E9, X4): the runtime's play-once path.
describe("startPane (play once, stage, seek origin)", () => {
  const log: string[] = [];
  const posts: Record<string, unknown>[] = [];
  let remounts = 0;
  let observers = 0;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const until = async (f: () => boolean, ms = 8000) => { const end = Date.now() + ms; while (!f() && Date.now() < end) await sleep(20); expect(f()).toBe(true); };
  const boot = (query: string) => {
    history.replaceState(null, "", `/?pane=m%2F1%2Fproposed&${query}`);
    mount();
    void startPane({
      spec: "m/1/proposed", script: steps, driven: true, embedded: true,
      ready: () => {},
      remount: async () => { remounts++; log.push("remount"); mount(); },
    });
  };
  const at = (k: number) => posts.some((m) => m.mkAt === "m/1/proposed" && m.k === k);
  const health = () => (window as unknown as { __mkHealth?: Health }).__mkHealth;
  beforeEach(() => {
    log.length = 0; posts.length = 0; remounts = 0; observers = 0;
    vi.spyOn(window, "postMessage").mockImplementation(((m: Record<string, unknown>) => {
      posts.push(m);
      if (typeof m.mkStage === "string") log.push(`mkStage:${m.h}`);
      if (m.mkAt === "m/1/proposed" && m.k === 0) log.push("mkAt0");
    }) as typeof window.postMessage);
    globalThis.ResizeObserver = class { constructor() { observers++; } observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("E6: mkOnce=1 · a 3-step script runs exactly once and rests held(3)", async () => {
    boot("mkOnce=1&mkFast=1&mkStageH=900");
    await until(() => at(3));
    await sleep(300);
    expect(health()).toMatchObject({ completed: 1, failed: 0 });
    expect(posts.filter((m) => m.mkAt === "m/1/proposed" && m.k === 0)).toHaveLength(1);
    expect(posts.filter((m) => m.mkGate === "m/1/proposed" && m.state === "held").length).toBeGreaterThan(0);
    expect(remounts).toBe(0); // a one-shot loop never starts a second run
    // gate loop:false → Forward at the end is a no-op
    dispatchEvent(new MessageEvent("message", { data: { mkPause: true }, source: window, origin: location.origin }));
    dispatchEvent(new MessageEvent("message", { data: { mkStep: 1 }, source: window, origin: location.origin }));
    await sleep(300);
    expect(posts.filter((m) => m.mkAt === "m/1/proposed" && m.k === 0)).toHaveLength(1);
  });

  it("E7: mkLoops=3 with and without loop:false · 3 completed runs in both cases", async () => {
    for (const loop of [undefined, false]) {
      posts.length = 0;
      history.replaceState(null, "", "/?pane=m%2F1%2Fproposed&mkLoops=3&mkFast=1");
      mount();
      void startPane({ spec: "m/1/proposed", script: steps, driven: true, loop, ready: () => {}, remount: async () => { mount(); } });
      await until(() => health()?.completed === 3, 15_000);
      await sleep(250);
      expect(health()).toMatchObject({ completed: 3, failed: 0 });
    }
  }, 40_000);

  it("E8: mkStageH=940 skips measuring and posts mkStage 940 first; absent measures once, then reset() before step 1", async () => {
    boot("mkOnce=1&mkFast=1&mkStageH=940");
    await until(() => at(0));
    expect(observers).toBe(0); // measureStage never ran
    expect(log.slice(0, 2)).toEqual(["mkStage:940", "mkAt0"]);

    posts.length = 0; log.length = 0; remounts = 0;
    boot("mkOnce=1&mkFast=1");
    await until(() => at(0), 15_000);
    expect(observers).toBe(1); // one silent measuring run
    expect(log.indexOf("remount")).toBeGreaterThanOrEqual(0);
    expect(log.indexOf("remount")).toBeLessThan(log.indexOf("mkAt0"));
    expect(log.findIndex((l) => l.startsWith("mkStage:"))).toBeLessThan(log.indexOf("mkAt0"));
  }, 30_000);

  it("X4: mkSeek from a sibling frame or with a failing origin check is ignored", async () => {
    boot("mkOnce=1&mkFast=1&mkStageH=900");
    await until(() => at(3));
    const sibling = document.body.appendChild(document.createElement("iframe")).contentWindow!;
    const seek = { mkSeek: { to: 1, play: true } };
    dispatchEvent(new MessageEvent("message", { data: seek, source: sibling, origin: location.origin }));
    dispatchEvent(new MessageEvent("message", { data: seek, source: window, origin: "http://evil.example" }));
    await sleep(400);
    expect(remounts).toBe(0);
    expect(posts.filter((m) => m.mkAt === "m/1/proposed" && m.k === 0)).toHaveLength(1);
    // control: the genuine message does seek
    dispatchEvent(new MessageEvent("message", { data: seek, source: window, origin: location.origin }));
    await until(() => remounts >= 1);
  });

  it("E9: playLoop on a 4-step script posts mkAt 0,1,2,3 then 4, and exactly one mkHealth", async () => {
    document.body.innerHTML = `<button data-testid="s1"></button><button data-testid="s2"></button><button data-testid="s3"></button><button data-testid="s4"></button>`;
    const four: ScriptStep[] = [...steps, { say: "four", target: "s4", act: "click", timeout: 200 }];
    const c = ctx(async () => {}, async () => {});
    await playLoop(document, four, c);
    const ks = vi.mocked(c.post).mock.calls.map(([m]) => m as Record<string, unknown>).filter((m) => "mkAt" in m).map((m) => m.k);
    expect(ks).toEqual([0, 1, 2, 3, 4]);
    expect(vi.mocked(c.post).mock.calls.filter(([m]) => "mkHealth" in (m as object))).toHaveLength(1);
  });
});

