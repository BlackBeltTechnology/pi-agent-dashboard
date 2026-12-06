/**
 * serve_mock_site readiness under a base (D11): a launcher that is ready only after the 30 s budget, and one that ignores
 * `--base` and answers at another base. Readiness is the marker `{"mockSite":true}` at `${base}__mock/decisions` and nothing
 * else: an open port, a 503, or the marker at the wrong base is never success.
 *
 * Clock: the 30 s budget is driven with fake `Date`/`setTimeout` (advanced 1 s per real 25 ms) while the launcher child, the
 * sockets and the probe are real. So "ready only after 31-35 s" is modelled as "the readiness trigger fires after the tool
 * has already given up at 30 s of (fake) time".
 * See change: serve-live-previews-on-capability-origin (D11; test-plan #X55, #X56).
 */
import * as fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import osDefault from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import frontendMockupLoop from "../extension.js";
import { children, DEFAULT_MAX_MS, resetMockSites, resolveReadyTimeouts, sites } from "../mock-site-serve.js";
import { freePort, httpGet, launchLog, makeFakeLauncherProject, portRefused } from "./mock-site-fake-launcher";

type Tool = { name: string; execute: (id: string, p: any) => Promise<{ content: { text: string }[]; details: any }> };
function fakePi() {
  const tools = new Map<string, Tool>();
  const events = { emit: vi.fn() };
  const pi: any = { registerTool: (t: Tool) => tools.set(t.name, t), registerCommand() {}, on() {}, events };
  frontendMockupLoop(pi);
  return { tool: tools.get("serve_mock_site")!, events };
}
const roots: string[] = [];
const realSetTimeout = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise<void>((r) => realSetTimeout(r, ms));

afterEach(() => {
  vi.useRealTimers();
  for (const c of children.values()) c.kill("SIGKILL");
  resetMockSites();
  delete process.env.FAKE_LOG;
  delete process.env.FAKE_READY_FILE;
  delete process.env.FAKE_IGNORE_BASE;
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

/** Run `start` while the fake clock advances 1 s per real 25 ms; `onTick(elapsedFakeMs)` runs on every step. */
async function runWithFakeClock<T>(start: () => Promise<T>, onTick: (elapsedMs: number) => void | Promise<void> = () => {}): Promise<{ result: T; elapsedMs: number; settledAt: number }> {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  const t0 = Date.now();
  let settled = false;
  const p = start().finally(() => {
    settled = true;
  });
  let tick = 0;
  while (!settled) {
    await realSleep(25);
    await vi.advanceTimersByTimeAsync(1000);
    tick++;
    await onTick(Date.now() - t0);
    if (tick > 400) throw new Error("the start never settled");
  }
  const result = await p;
  const elapsedMs = Date.now() - t0;
  vi.useRealTimers();
  return { result, elapsedMs, settledAt: elapsedMs };
}

describe("T.X55 — start timeout under a base: readiness only after the budget", () => {
  it("a launcher that becomes ready after 31 s: `not ready: stuck in stage` + log tail, child killed, port freed, no false success, a later trigger leaves no listener", async () => {
    const { root, log } = makeFakeLauncherProject();
    roots.push(root);
    const ready = path.join(root, "ready.flag");
    process.env.FAKE_LOG = log;
    process.env.FAKE_READY_FILE = ready;
    const { tool } = fakePi();
    const port = await freePort();
    const base = "/some/prefix/";

    let sawListening = false;
    const { result, elapsedMs } = await runWithFakeClock(
      () => tool.execute("t", { dir: root, port, base }),
      async (elapsed) => {
        if (elapsed >= 5000 && elapsed < 28_000 && !sawListening) {
          // The launcher is up and the port is open, yet the tool must not report success: the marker is not served.
          expect((await httpGet(port, `${base}__mock/decisions`)).status).toBe(503);
          sawListening = true;
          expect(sites.get(port)?.status).toBe("starting"); // registered at spawn time, never reported as up: no false success
        }
      },
    );

    expect(sawListening).toBe(true);
    expect(elapsedMs).toBeGreaterThanOrEqual(30_000); // the budget was honoured, not cut short
    expect(elapsedMs).toBeLessThan(40_000); // the stall window runs from the last progress, child boot included
    const text = result.content[0].text;
    expect(text).toContain('not ready: stuck in stage "listening" for 30 s');
    expect(text).toContain(`probed ${base}__mock/decisions`);
    expect(text).toContain("fake-launcher: waiting for readiness on base /some/prefix/"); // the log tail
    expect(result.details.local).toBeUndefined();
    expect(text).not.toMatch(/^\s*local:/m);
    expect(launchLog(log).map((l) => l.argv)).toEqual([expect.arrayContaining(["--base", base, "--port", String(port)])]); // started exactly once
    expect(children.size).toBe(0);
    expect(await portRefused(port)).toBe(true); // child killed, port freed

    // The "31-35 s" moment: the readiness trigger fires AFTER the tool gave up. Nothing can answer any more.
    fs.writeFileSync(ready, "now");
    await realSleep(600);
    expect(await portRefused(port)).toBe(true);
    expect(children.size).toBe(0);
    expect(launchLog(log)).toHaveLength(1); // no respawn
    // The port is reusable at once by a fresh start (a later-ready child left nothing behind).
    process.env.FAKE_READY_FILE = ready; // trigger already present: ready immediately
    const again = await tool.execute("t", { dir: root, port, base });
    expect(again.details.local).toBe(`http://localhost:${port}${base}`);
  }, 60_000);
});

describe("T.X56 — readiness under the wrong base", () => {
  it("app config base `/app/`, launcher ignores --base and serves `/app/`: the probe of `/some/prefix/__mock/decisions` is 404, never ready, the URL is in the error, the child is killed", async () => {
    const { root, log } = makeFakeLauncherProject({ appBase: "/app/" });
    roots.push(root);
    process.env.FAKE_LOG = log;
    process.env.FAKE_IGNORE_BASE = "/app/";
    const { tool } = fakePi();
    const port = await freePort();
    const base = "/some/prefix/";

    let checked = false;
    const { result, elapsedMs } = await runWithFakeClock(
      () => tool.execute("t", { dir: root, port, base }),
      async (elapsed) => {
        if (elapsed >= 5000 && elapsed < 28_000 && !checked) {
          checked = true;
          // The launcher is healthy at `/app/`, and 404 at the requested base: exactly the mismatch the probe must not forgive.
          expect(JSON.parse((await httpGet(port, "/app/__mock/decisions")).body)).toEqual({ mockSite: true });
          expect((await httpGet(port, `${base}__mock/decisions`)).status).toBe(404);
        }
      },
    );

    expect(checked).toBe(true);
    expect(elapsedMs).toBeGreaterThanOrEqual(30_000);
    expect(elapsedMs).toBeLessThan(40_000); // the stall window runs from the last progress, child boot included
    const text = result.content[0].text;
    expect(text).toContain('not ready: stuck in stage "listening" for 30 s');
    expect(text).toContain(`probed ${base}__mock/decisions`); // the URL that never answered
    expect(text).not.toContain("/app/__mock/decisions");
    expect(result.details.local).toBeUndefined(); // never reports success
    expect(launchLog(log)[0].argv).toEqual(expect.arrayContaining(["--base", base])); // the flag WAS passed; the launcher ignored it
    expect(children.size).toBe(0);
    expect(await portRefused(port)).toBe(true);
  }, 60_000);
});

describe("ME2 — stall-window clamp and precedence", () => {
  const OLD = { stall: process.env.MOCK_SITE_READY_STALL_MS, max: process.env.MOCK_SITE_READY_MAX_MS };
  afterEach(() => {
    for (const [k, v] of [["MOCK_SITE_READY_STALL_MS", OLD.stall], ["MOCK_SITE_READY_MAX_MS", OLD.max]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  });
  it("`readyTimeoutMs` 4999 / 5000 / 180000 / 180001 ⇒ 5 s / 5 s / 180 s / 180 s, never an error", () => {
    expect(resolveReadyTimeouts(4999).stallMs).toBe(5000);
    expect(resolveReadyTimeouts(5000).stallMs).toBe(5000);
    expect(resolveReadyTimeouts(180_000).stallMs).toBe(180_000);
    expect(resolveReadyTimeouts(180_001).stallMs).toBe(180_000);
    expect(resolveReadyTimeouts().stallMs).toBe(30_000);
  });
  it("param over env over defaults; the hard cap is never below the window", () => {
    process.env.MOCK_SITE_READY_STALL_MS = "10000";
    expect(resolveReadyTimeouts().stallMs).toBe(10_000);
    expect(resolveReadyTimeouts(60_000).stallMs).toBe(60_000); // param wins over env
    process.env.MOCK_SITE_READY_MAX_MS = "20000";
    expect(resolveReadyTimeouts(60_000)).toEqual({ stallMs: 60_000, maxMs: 60_000 });
    delete process.env.MOCK_SITE_READY_STALL_MS;
    delete process.env.MOCK_SITE_READY_MAX_MS;
    expect(resolveReadyTimeouts().maxMs).toBe(DEFAULT_MAX_MS);
  });
  it("end to end: a silent launcher with readyTimeoutMs 5000 is given up on after a 5 s stall", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    process.env.FAKE_READY_FILE = path.join(root, "never.flag");
    const { tool } = fakePi();
    const port = await freePort();
    const { result, elapsedMs } = await runWithFakeClock(() => tool.execute("t", { dir: root, port, readyTimeoutMs: 5000 }));
    expect(result.content[0].text).toContain('for 5 s');
    expect(elapsedMs).toBeLessThan(15_000);
  }, 60_000);
});

describe("MX1 — staged, progress-aware readiness", () => {
  it("stages reach `onUpdate` in order and the result names the final stage", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const { tool } = fakePi();
    const stages: string[] = [];
    const port = await freePort();
    const r = await (tool as any).execute("t", { dir: root, port }, undefined, (u: any) => stages.push(u.details.stage));
    expect(stages).toEqual(["preparing", "spawned", "listening", "serving", "ready"]);
    expect(r.details.stage).toBe("ready");
  }, 60_000);

  it("(a) silent after listening: killed after the 30 s stall with stage, elapsed and load; Windows omits the load", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    process.env.FAKE_READY_FILE = path.join(root, "never.flag");
    const { tool } = fakePi();
    const port = await freePort();
    const spy = vi.spyOn(osDefault, "loadavg").mockReturnValue([6.2, 5, 4]);
    syncBuiltinESMExports();
    const plat = Object.getOwnPropertyDescriptor(process, "platform")!;
    // Pin the platform for BOTH runs: on a real Windows host the first run would (rightly) omit the load too.
    Object.defineProperty(process, "platform", { value: "linux" });
    try {
      const a = await runWithFakeClock(() => tool.execute("t", { dir: root, port }));
      expect(a.result.content[0].text).toMatch(/not ready: stuck in stage "listening" for 30 s \(elapsed \d+ s, load 6\.2\/\d+ cores\)/);
      Object.defineProperty(process, "platform", { value: "win32" });
      const b = await runWithFakeClock(() => tool.execute("t", { dir: root, port }));
      expect(b.result.content[0].text).toMatch(/stuck in stage "listening" for 30 s \(elapsed \d+ s\)/);
      expect(b.result.content[0].text).not.toContain("load");
    } finally {
      Object.defineProperty(process, "platform", plat);
      spy.mockRestore();
      syncBuiltinESMExports();
    }
  }, 90_000);

  it("(b) output every few seconds keeps a slow start alive past the stall window; (c) a start that never gets ready fails at the hard cap", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const ready = path.join(root, "ready.flag");
    process.env.FAKE_READY_FILE = ready;
    process.env.FAKE_PRINT_EVERY_MS = "150"; // ≈ 4 fake seconds per print on the fake clock
    const { tool } = fakePi();
    const port = await freePort();
    const slow = await runWithFakeClock(() => tool.execute("t", { dir: root, port }), (elapsed) => { if (elapsed > 100_000) fs.writeFileSync(ready, "go"); });
    expect(slow.result.details.local).toBeDefined(); // 100+ s of progress never tripped the 30 s stall
    expect(slow.elapsedMs).toBeGreaterThan(60_000);
    await tool.execute("t", { stop: true, port: slow.result.details.port });
    fs.rmSync(ready);
    const never = await runWithFakeClock(() => tool.execute("t", { dir: root, port }));
    expect(never.result.content[0].text).toMatch(/not ready: still in stage "listening" at the 180 s cap/);
    expect(never.elapsedMs).toBeGreaterThanOrEqual(180_000);
  }, 120_000);

  it("(d) abort during the start kills the child, frees the port and aborts the reservation signal", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    process.env.FAKE_READY_FILE = path.join(root, "never.flag");
    const { tool, events } = fakePi();
    events.emit.mockImplementation((_c: string, d: any) => { d.pending = Promise.resolve({ base: "/preview/ABCDEFGHIJKLMNOPQRSTUV/" }); });
    const ac = new AbortController();
    const port = await freePort();
    const p = (tool as any).execute("t", { dir: root, port }, ac.signal);
    for (let i = 0; i < 200 && sites.get(port)?.stage !== "listening"; i++) await realSleep(50);
    ac.abort();
    const r = await p;
    expect(r.details.local).toBeUndefined();
    expect(children.size).toBe(0);
    expect(await portRefused(port)).toBe(true);
    expect(events.emit.mock.calls[0][1].signal.aborted).toBe(true);
    // an already-aborted signal starts nothing
    const pre = new AbortController(); pre.abort();
    const r2 = await (tool as any).execute("t", { dir: root, port: await freePort() }, pre.signal);
    expect(r2.details.local).toBeUndefined();
    expect(children.size).toBe(0);
  }, 60_000);
});
