/**
 * `server.stop()` (the idle-timer path) closes the gate first and waits for
 * in-flight credential writes; create/stop cycles never carry a closed gate.
 * Pins test-plan #E13 and #E14. See change: settle-server-credential-writes-on-exit.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { exitBarrier } from "../lifecycle/credential-exit-barrier.js";
import { _setRuntimeModuleLoaderForTests, getServerModelRuntime } from "../model-proxy/server-model-runtime.js";

async function boot() {
  const { createServer } = await import("../server.js");
  const server = await createServer({
    port: 0, piPort: 0, host: "127.0.0.1", dev: true,
    autoShutdown: false, shutdownIdleSeconds: 999, tunnel: false,
  } as never);
  await server.start();
  return server;
}

describe("server.stop() settles credential writes", () => {
  afterEach(() => {
    exitBarrier.reopen();
    _setRuntimeModuleLoaderForTests(null);
  });

  it("E13: closes the gate at the start of stop and resolves only after the write", async () => {
    const server = await boot();
    let release!: () => void;
    const write = new Promise<void>((r) => {
      release = r;
    });
    _setRuntimeModuleLoaderForTests(async () => ({
      ModelRuntime: { create: async () => ({ getProviders: () => [], settleCredentialWrites: () => write }) },
    }));
    await getServerModelRuntime();

    let stopped = false;
    const stopping = server.stop().then(() => {
      stopped = true;
    });
    await vi.waitFor(() => expect(exitBarrier.isClosed()).toBe(true));
    await new Promise((r) => setTimeout(r, 300));
    expect(stopped).toBe(false);

    release();
    await stopping;
    expect(stopped).toBe(true);
  }, 30_000);

  it("E13: with nothing pending, stop adds no meaningful delay", async () => {
    const server = await boot();
    // Times stop() itself; the spy only proves stop() settled and found nothing pending.
    const spy = vi.spyOn(exitBarrier, "settle");
    const t0 = performance.now();
    await server.stop();
    const total = performance.now() - t0;
    const settle = spy.mock.results[0]?.value as Promise<unknown> | undefined;
    expect(spy).toHaveBeenCalledTimes(1);
    await expect(settle).resolves.toMatchObject({ timedOut: false });
    // Teardown dominates; the settle itself must not push it near the 2 s budget.
    expect(total).toBeLessThan(1500);
  }, 30_000);

  it("E14: a create/stop cycle leaves no closed gate for the next server", async () => {
    const first = await boot();
    await first.stop();
    expect(exitBarrier.isClosed()).toBe(true);

    const second = await boot();
    expect(exitBarrier.isClosed()).toBe(false);
    await second.stop();
  }, 60_000);
});
