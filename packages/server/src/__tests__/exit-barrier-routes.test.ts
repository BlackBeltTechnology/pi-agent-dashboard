/**
 * `/api/shutdown` and `/api/restart` close the auth gate at their point of no
 * return, reply first, then exit only after in-flight credential writes settle,
 * and keep their exit code when a SIGTERM races them. Pins test-plan
 * #E8-#E11. See change: settle-server-credential-writes-on-exit.
 */
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const spawnRestart = vi.hoisted(() => vi.fn());
vi.mock("../spawn-process/restart-helper.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../spawn-process/restart-helper.js")>()),
  spawnRestart,
}));

import { ELECTRON_RESTART_EXIT_CODE } from "@blackbelt-technology/pi-dashboard-shared/electron-restart.js";
import { exitBarrier, settleThenExit } from "../lifecycle/credential-exit-barrier.js";
import { createExitSignalHandler } from "../lifecycle/exit-signal.js";
import { _setRuntimeModuleLoaderForTests, getServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import { registerSystemRoutes } from "../routes/system-routes.js";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Count real settle executions: `run` is private, memoized behind `settle()`. */
function spyOnSettleRun() {
  const spy = vi.spyOn(exitBarrier as unknown as { run: (...args: unknown[]) => Promise<unknown> }, "run");
  spy.mockClear();
  return spy;
}

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Install a runtime whose snapshot-style settle waits on `pending`. */
async function runtimeWithPendingWrite() {
  const write = deferred();
  const settleCredentialWrites = vi.fn(() => write.promise);
  _setRuntimeModuleLoaderForTests(async () => ({
    ModelRuntime: { create: async () => ({ getProviders: () => [], settleCredentialWrites }) },
  }));
  await getServerModelRuntime();
  return { write, settleCredentialWrites };
}

describe("exit routes settle credential writes before exiting", () => {
  let fastify: FastifyInstance;
  let exitSpy: ReturnType<typeof vi.spyOn>;
  const originalArgv = [...process.argv];
  const originalStarter = process.env.DASHBOARD_STARTER;
  const originalInstance = process.env.PI_DASHBOARD_ELECTRON_INSTANCE;

  async function boot(config: Record<string, unknown> = {}) {
    fastify = Fastify();
    registerSystemRoutes(fastify, {
      sessionManager: {} as never,
      preferencesStore: { flush: () => {} } as never,
      metaPersistence: { flushAll: () => {} } as never,
      config: { port: 8123, piPort: 9876, dev: false, ...config } as never,
      networkGuard: (async () => {}) as never,
      piGateway: { broadcast() {}, close() {} } as never,
    });
  }

  beforeEach(() => {
    spawnRestart.mockReset();
    exitBarrier.reopen();
    exitSpy = vi.spyOn(process, "exit").mockImplementation((() => undefined as never) as never);
    process.argv[1] = "/srv/pi-dashboard/src/cli.ts";
    delete process.env.DASHBOARD_STARTER;
    delete process.env.PI_DASHBOARD_ELECTRON_INSTANCE;
  });

  afterEach(async () => {
    await tick(300);
    await fastify?.close();
    exitSpy.mockRestore();
    process.argv.splice(0, process.argv.length, ...originalArgv);
    if (originalStarter === undefined) delete process.env.DASHBOARD_STARTER;
    else process.env.DASHBOARD_STARTER = originalStarter;
    if (originalInstance === undefined) delete process.env.PI_DASHBOARD_ELECTRON_INSTANCE;
    else process.env.PI_DASHBOARD_ELECTRON_INSTANCE = originalInstance;
    exitBarrier.reopen();
    _setRuntimeModuleLoaderForTests(null);
  });

  it("E9: /api/shutdown replies first, closes the gate, exits 0 only after the write settles", async () => {
    const { write } = await runtimeWithPendingWrite();
    await boot();

    const res = await fastify.inject({ method: "POST", url: "/api/shutdown", payload: {} });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(exitBarrier.isClosed()).toBe(true);
    await tick(400);
    expect(exitSpy).not.toHaveBeenCalled();

    write.resolve();
    await vi.waitFor(() => expect(exitSpy).toHaveBeenCalledTimes(1));
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it("E8: a refused restart (ephemeral server) leaves the gate open", async () => {
    await boot({ ephemeral: true });

    const res = await fastify.inject({ method: "POST", url: "/api/restart", payload: {} });

    expect(res.statusCode).toBe(409);
    expect(exitBarrier.isClosed()).toBe(false);
    expect(spawnRestart).not.toHaveBeenCalled();
  });

  it("E8: a restart that cannot resolve the CLI path leaves the gate open", async () => {
    await boot();
    process.argv.length = 1;

    const res = await fastify.inject({ method: "POST", url: "/api/restart", payload: {} });

    expect(res.json()).toMatchObject({ ok: false });
    expect(exitBarrier.isClosed()).toBe(false);
    expect(spawnRestart).not.toHaveBeenCalled();
  });

  it("E8: a spawnRestart that throws synchronously reopens the gate", async () => {
    await boot();
    spawnRestart.mockImplementationOnce(() => {
      throw new Error("spawn ENOENT");
    });

    const res = await fastify.inject({ method: "POST", url: "/api/restart", payload: {} });

    expect(res.statusCode).toBe(500);
    expect(exitBarrier.isClosed()).toBe(false);
    expect(exitBarrier.latchedExitCode()).toBeNull();
    await tick(400);
    expect(exitSpy).not.toHaveBeenCalled();
  });

  it("E10: an Electron restart keeps ELECTRON_RESTART_EXIT_CODE when SIGTERM races it", async () => {
    process.env.DASHBOARD_STARTER = "Electron";
    process.env.PI_DASHBOARD_ELECTRON_INSTANCE = "inst-1";
    const { write } = await runtimeWithPendingWrite();
    await boot();
    const run = spyOnSettleRun();

    const res = await fastify.inject({ method: "POST", url: "/api/restart", payload: {} });
    expect(res.statusCode).toBe(200);
    expect(exitBarrier.isClosed()).toBe(true);
    // The orchestrator's SIGTERM lands inside the route's exit window.
    const onSignal = createExitSignalHandler({
      recordExitIntent: () => {},
      flush: () => {},
      settleThenExit: (code) => settleThenExit(code),
      log: () => {},
    });
    onSignal("SIGTERM");
    await tick(400);
    expect(exitSpy).not.toHaveBeenCalled();

    write.resolve();
    await vi.waitFor(() => expect(exitSpy).toHaveBeenCalled());
    expect(exitSpy).toHaveBeenCalledWith(ELECTRON_RESTART_EXIT_CODE);
    expect(exitSpy).not.toHaveBeenCalledWith(0);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("E11: a standalone restart shares one settle with the orchestrator's SIGTERM", async () => {
    const { write } = await runtimeWithPendingWrite();
    await boot();
    const run = spyOnSettleRun();

    const res = await fastify.inject({ method: "POST", url: "/api/restart", payload: {} });
    expect(res.statusCode).toBe(200);
    expect(spawnRestart).toHaveBeenCalledTimes(1);
    expect(exitBarrier.isClosed()).toBe(true);
    const onSignal = createExitSignalHandler({
      recordExitIntent: () => {},
      flush: () => {},
      settleThenExit: (code) => settleThenExit(code),
      log: () => {},
    });
    onSignal("SIGTERM");
    await tick(400);
    expect(exitSpy).not.toHaveBeenCalled();

    write.resolve();
    await vi.waitFor(() => expect(exitSpy).toHaveBeenCalled());
    expect(run).toHaveBeenCalledTimes(1);
    expect(new Set(exitSpy.mock.calls.map((c: unknown[]) => c[0]))).toEqual(new Set([0]));
  });
});
