/**
 * Survives suspend: the 5 s heartbeat notes a resume (gap > 20 s), probes every owned site and restarts a dead one once after two
 * consecutive failed probes, keeps the base on restart, re-resolves the LAN address. The restart itself is exercised against a fake
 * launcher. See change: harden-mock-site-lifecycle (design D10; test-plan #MX9; tasks 6.2).
 */
import * as http from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { children, resetMockSites, type Site, serveDeps, sites } from "../mock-site-serve.js";
import { MAX_RESTARTS_PER_SITE, startMockSiteHeartbeat } from "../mock-site-watch.js";
import { freePort, launchLog, makeFakeLauncherProject, makeServeTool, rmFixtureRoot } from "./mock-site-fake-launcher";

const lan = vi.hoisted(() => ({ ip: "10.0.0.1" as string | null }));
const restartCalls = vi.hoisted(() => ({ n: 0 }));
vi.mock("../mock-site-serve.js", async (orig) => {
  const actual = await orig<typeof import("../mock-site-serve.js")>();
  return {
    ...actual,
    lanIp: () => lan.ip,
    // only the heartbeat's own import is counted; the real implementation is exercised through `actual` below
    restartOwnedSite: vi.fn(async (site: Site) => { restartCalls.n++; site.restarts++; site.failedProbes = 0; return true; }),
  };
});
const realRestart = (await vi.importActual<typeof import("../mock-site-serve.js")>("../mock-site-serve.js")).restartOwnedSite;

const realSetTimeout = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise<void>((r) => realSetTimeout(r, ms));
const roots: string[] = [];
const servers: http.Server[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const s of servers.splice(0)) s.close();
  for (const c of children.values()) c.kill("SIGKILL");
  resetMockSites();
  restartCalls.n = 0;
  lan.ip = "10.0.0.1";
  delete process.env.FAKE_LOG;
  for (const r of roots.splice(0)) rmFixtureRoot(r);
});

function fakeSite(port: number, over: Partial<Site> = {}): Site {
  const site = {
    port, root: "/nowhere", rootId: "x", lan: false, base: null, child: null, pid: 1, owned: true, startedAt: 0, stage: "ready", status: "up",
    ready: Promise.resolve({ ok: false, error: "" }), launcher: "", config: "", generated: "", baseFlag: null, forceFlag: null, lockFlag: null, abortReservation: () => {},
    aborted: false, expectExit: false, exited: false, tail: "", progressAt: 0, restarts: 0, reuseCount: 0, lanIp: "10.0.0.1", lanStale: false,
    warm: "skipped", failedProbes: 0, ...over,
  } as unknown as Site;
  sites.set(port, site);
  return site;
}
const aliveServer = async (port: number): Promise<http.Server> => {
  const s = http.createServer((_q, r) => { r.setHeader("content-type", "application/json"); r.end('{"mockSite":true}'); });
  servers.push(s);
  await new Promise<void>((res) => s.listen(port, "127.0.0.1", () => res()));
  return s;
};

describe("MX9 — heartbeat (fake timers)", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date", "setTimeout", "clearTimeout"], now: 1_700_000_000_000 }); });
  /** One heartbeat tick whose gap since the previous tick is exactly `gapMs`. */
  const tickAfter = async (gapMs: number) => {
    vi.setSystemTime(Date.now() + gapMs - 5000);
    await vi.advanceTimersByTimeAsync(5000);
    await realSleep(200); // the probe is real network I/O: let it settle
  };

  it("a gap of 21 s is a resume; 19 s and 20 s are not", async () => {
    const dead = await freePort();
    const site = fakeSite(dead);
    const stop = startMockSiteHeartbeat();
    await tickAfter(5000);
    await tickAfter(19_000);
    await tickAfter(20_000);
    expect(site.failedProbes).toBe(0); // nothing was probed
    await tickAfter(21_000);
    expect(site.failedProbes).toBe(1); // probe 1 on the gap tick
    stop();
  });

  it("a dead site is restarted exactly once, after two consecutive failed probes (gap tick, then the next tick)", async () => {
    const site = fakeSite(await freePort());
    const stop = startMockSiteHeartbeat();
    await tickAfter(21_000);
    expect(restartCalls.n).toBe(0);
    await tickAfter(5000);
    expect(restartCalls.n).toBe(1);
    await tickAfter(5000);
    await tickAfter(5000);
    expect(restartCalls.n).toBe(1); // restarted once; the mock healed it, so later ticks stay quiet
    expect(site.restarts).toBe(1);
    stop();
  });

  it("one failed probe followed by a pass does not restart", async () => {
    const port = await freePort();
    const site = fakeSite(port);
    const stop = startMockSiteHeartbeat();
    await tickAfter(21_000);
    expect(site.failedProbes).toBe(1);
    await aliveServer(port);
    await tickAfter(5000);
    expect(site.failedProbes).toBe(0);
    expect(restartCalls.n).toBe(0);
    stop();
  });

  it("at most 3 restarts per site; adopted sites are never probed or restarted", async () => {
    const site = fakeSite(await freePort(), { restarts: MAX_RESTARTS_PER_SITE });
    const adopted = fakeSite(await freePort(), { owned: false });
    const stop = startMockSiteHeartbeat();
    await tickAfter(21_000);
    await tickAfter(5000);
    await tickAfter(5000);
    expect(restartCalls.n).toBe(0);
    expect(site.failedProbes).toBeGreaterThanOrEqual(2);
    expect(adopted.failedProbes).toBe(0);
    stop();
  });

  it("a changed LAN address marks the site lanStale; the stop function clears the timer", async () => {
    const site = fakeSite(await freePort(), { lan: true });
    const stop = startMockSiteHeartbeat();
    lan.ip = "192.168.0.77";
    await tickAfter(21_000);
    expect(site.lanStale).toBe(true);
    stop();
    const before = site.failedProbes;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(site.failedProbes).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the timer is unref'd (it never keeps the process alive)", () => {
    const spy = vi.spyOn(globalThis, "setInterval");
    const stop = startMockSiteHeartbeat();
    const timer = spy.mock.results[0].value as { unref?: () => void; hasRef?: () => boolean };
    expect(timer.hasRef?.()).toBe(false);
    stop();
  });
});

describe("restartOwnedSite — base kept, port release awaited (real fake launcher)", () => {
  it("restarts under the same base without a new reservation event or an aborted signal", async () => {
    const { root, log } = makeFakeLauncherProject();
    roots.push(root);
    process.env.FAKE_LOG = log;
    const base = "/preview/ABCDEFGHIJKLMNOPQRSTUV/";
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base }); });
    const port = await freePort();
    await tool.execute("t", { dir: root, port });
    const site = sites.get(port)!;
    const oldPid = site.pid;
    expect(await realRestart(site)).toBe(true);
    expect(site.pid).not.toBe(oldPid);
    expect(site.status).toBe("up");
    expect(site.base).toBe(base);
    expect(launchLog(log)).toHaveLength(2);
    expect(launchLog(log)[1].argv).toEqual(expect.arrayContaining(["--base", base, "--port", String(port)]));
    expect(emitted).toHaveLength(1); // no new reservation
    expect(emitted[0].signal.aborted).toBe(false);
  }, 60_000);

  it("B1: a site that has been up for longer than the stall window restarts (the restart's own progress clock starts fresh)", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const { tool } = await makeServeTool();
    const port = await freePort();
    await tool.execute("t", { dir: root, port });
    const site = sites.get(port)!;
    site.progressAt = Date.now() - 10 * 60_000; // up and silent for ten minutes: the resume case
    site.warm = "degraded: an old reason";
    site.downReason = "an old reason";
    expect(await realRestart(site)).toBe(true);
    expect(site.status).toBe("up");
    expect(site.warm).toBe("skipped");
    expect(site.downReason).toBeUndefined();
  }, 60_000);

  it("a port that is not released within 5 s leaves the site `down` naming the holder, and aborts the reservation signal", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const { tool, emitted } = await makeServeTool((p) => { p.pending = Promise.resolve({ base: "/preview/ABCDEFGHIJKLMNOPQRSTUV/" }); });
    const port = await freePort();
    await tool.execute("t", { dir: root, port });
    const site = sites.get(port)!;
    const realInUse = serveDeps.portInUse;
    const realOwner = serveDeps.findPortOwner;
    serveDeps.portInUse = async () => true; // a grandchild still holds it
    serveDeps.findPortOwner = async () => ({ pid: 999, command: "stuck-grandchild" });
    try {
      expect(await realRestart(site)).toBe(false);
    } finally {
      serveDeps.portInUse = realInUse;
      serveDeps.findPortOwner = realOwner;
    }
    expect(site.status).toBe("down");
    expect(site.downReason).toContain("stuck-grandchild (pid 999)");
    expect(emitted[0].signal.aborted).toBe(true);
  }, 60_000);
});
