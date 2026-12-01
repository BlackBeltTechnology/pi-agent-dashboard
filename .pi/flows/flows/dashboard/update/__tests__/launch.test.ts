import { afterEach, describe, expect, it, vi } from "vitest";

const spawnMock = vi.hoisted(() => {
  // Minimal ChildProcess: emits "spawn" (or "error" when spawnError is set) on the next tick.
  const state = { spawnError: null as Error | null };
  const fn = vi.fn(() => {
    const handlers: Record<string, (e?: unknown) => void> = {};
    const child = {
      pid: 4242,
      unref: () => {},
      once(ev: string, cb: (e?: unknown) => void) {
        handlers[ev] = cb;
        return child;
      },
    };
    setTimeout(() => (state.spawnError ? handlers.error?.(state.spawnError) : handlers.spawn?.()), 0);
    return child;
  });
  return Object.assign(fn, { state });
});
vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawn: spawnMock,
}));

import { markBuilt, readStatus } from "../_lib.ts";
import launch from "../launch.ts";
import { cleanup, dashboardCheckout, fakeCtx, installFacade, tmpDir } from "./helpers.ts";

afterEach(() => {
  cleanup();
  spawnMock.mockClear();
  spawnMock.state.spawnError = null;
  vi.restoreAllMocks();
});

const running = (cmd: string) => (cmd === "pi-dashboard status" ? { ok: true, out: "running (pid 1)" } : undefined);
const notRunning = (cmd: string) =>
  cmd === "pi-dashboard status" ? { ok: false, out: "dashboard not running" } : undefined;

describe("#E18 watcher arguments", () => {
  it("passes projectRoot=ctx.cwd, resultsRoot=process.cwd(), flowName, detached", async () => {
    const a = dashboardCheckout();
    const b = tmpDir();
    vi.spyOn(process, "cwd").mockReturnValue(b);
    markBuilt(a);
    installFacade(running);
    const before = Date.now();
    await launch({}, fakeCtx(a, { flowName: "dashboard:update" }));
    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [, argv, opts] = spawnMock.mock.calls[0] as unknown as [string, string[], { detached: boolean }];
    expect(argv).toContain(`projectRoot=${a}`);
    expect(argv).toContain(`resultsRoot=${b}`);
    expect(argv).toContain("flowName=dashboard:update");
    // Completion baseline is taken BEFORE the spawn, not when the watcher starts.
    const since = Number(argv.find((a) => a.startsWith("since="))?.slice(6));
    expect(since).toBeGreaterThanOrEqual(before);
    expect(since).toBeLessThanOrEqual(Date.now());
    expect(opts.detached).toBe(true);
  });
});

describe("watcher spawn failure", () => {
  it("rejects and does not record a launch when the watcher cannot start", async () => {
    const cwd = dashboardCheckout();
    markBuilt(cwd);
    installFacade(running);
    spawnMock.state.spawnError = Object.assign(new Error("spawn EAGAIN"), { code: "EAGAIN" });
    await expect(launch({}, fakeCtx(cwd))).rejects.toThrow(/EAGAIN/);
    expect(readStatus(cwd).launched).toBeUndefined();
  });
});

describe("#E14 never launch an unbuilt tree", () => {
  it("throws without status.built and never starts the dashboard", async () => {
    const cwd = dashboardCheckout();
    const calls = installFacade(notRunning);
    await expect(launch({}, fakeCtx(cwd))).rejects.toThrow(/build did not succeed/);
    expect(calls).not.toContain("pi-dashboard start");
  });

  it("starts the dashboard when status.built is set", async () => {
    const cwd = dashboardCheckout();
    markBuilt(cwd);
    const calls = installFacade(notRunning);
    await launch({}, fakeCtx(cwd));
    expect(calls).toContain("pi-dashboard start");
  });
});
