/**
 * The completion test's private stream function vs the shared `getStreamSimpleFn()`
 * (test-plan #E27): a server plugin reaches `getStreamSimpleFn()` with its whole
 * opts object and must not be able to pass a `fetch` that sees resolved
 * credentials, a stored-credential override or a retry count.
 *
 * Harness glue follows `__tests__/internal-registry.test.ts` (fake runtime).
 *
 * See change: add-provider-completion-test (D2).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { exitBarrier, ServerStoppingError } from "../../lifecycle/credential-exit-barrier.js";
import * as singleton from "../registry-singleton.js";
import { _setRuntimeModuleLoaderForTests } from "../server-model-runtime.js";

const model = { provider: "anthropic", id: "claude-haiku-4-5", headers: {} };

function fakeRuntime() {
  return {
    getProviders: () => [{ id: "anthropic" }],
    getModels: () => [],
    getProvider: () => ({ id: "anthropic", auth: { oauth: {} } }),
    getAuth: vi.fn(async () => ({ auth: { apiKey: "k" } })),
    streamSimple: vi.fn((..._args: unknown[]) => (async function* () {})()),
    registerProvider: vi.fn(),
    unregisterProvider: vi.fn(),
    checkAuth: vi.fn(async () => undefined),
  };
}

async function ready() {
  const runtime = fakeRuntime();
  _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }));
  await singleton.getModelRegistry();
  return runtime;
}

afterEach(() => {
  exitBarrier.reopen();
  singleton.disposeModelRegistry();
  _setRuntimeModuleLoaderForTests(null);
});

describe("getStreamSimpleFn stays narrow, getTestStreamFn is the private wide one", () => {
  it("E27: plugin opts reach the runtime only as headers/maxTokens/temperature/signal", async () => {
    const runtime = await ready();
    const fn = singleton.getStreamSimpleFn();
    if (!fn) throw new Error("no stream fn");
    const signal = new AbortController().signal;
    const opts = {
      fetch: vi.fn(),
      apiKey: "x",
      onResponse: vi.fn(),
      maxRetries: 5,
      timeoutMs: 1,
      transport: "websocket",
      headers: { "X-A": "1" },
      maxTokens: 7,
      temperature: 0.2,
      signal,
    };

    fn(model, {}, opts as never);

    expect(runtime.streamSimple).toHaveBeenCalledTimes(1);
    const forwarded = runtime.streamSimple.mock.calls[0][2] as Record<string, unknown>;
    expect(Object.keys(forwarded).sort()).toEqual(["headers", "maxTokens", "signal", "temperature"]);
  });

  it("E27: getTestStreamFn forwards fetch, onResponse, timeoutMs, transport, signal, headers, maxTokens and forces maxRetries 0", async () => {
    const runtime = await ready();
    const fn = singleton.getTestStreamFn();
    if (!fn) throw new Error("no test stream fn");
    const signal = new AbortController().signal;
    const f = vi.fn();
    const onResponse = vi.fn();

    fn(model, {}, { fetch: f, onResponse, timeoutMs: 15_000, transport: "sse", signal, headers: { "X-A": "1" }, maxTokens: 16 });

    const forwarded = runtime.streamSimple.mock.calls[0][2] as Record<string, unknown>;
    expect(forwarded).toEqual({
      fetch: f,
      onResponse,
      maxRetries: 0,
      timeoutMs: 15_000,
      transport: "sse",
      signal,
      headers: { "X-A": "1" },
      maxTokens: 16,
    });
    expect("apiKey" in forwarded).toBe(false);
  });

  it("E27: apiKey is forwarded only when given as the explicit test key", async () => {
    const runtime = await ready();
    const fn = singleton.getTestStreamFn();
    if (!fn) throw new Error("no test stream fn");

    fn(model, {}, { apiKey: "sk-env-1" });

    expect(runtime.streamSimple.mock.calls[0][2]).toMatchObject({ apiKey: "sk-env-1", maxRetries: 0 });
  });

  it("is null before the registry is built and refuses once the exit gate closed", async () => {
    expect(singleton.getTestStreamFn()).toBeNull();
    const runtime = await ready();
    const fn = singleton.getTestStreamFn();
    if (!fn) throw new Error("no test stream fn");
    exitBarrier.closeGate();
    expect(() => fn(model, {}, {})).toThrow(ServerStoppingError);
    expect(runtime.streamSimple).not.toHaveBeenCalled();
  });
});
