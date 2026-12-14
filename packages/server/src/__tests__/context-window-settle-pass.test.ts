/**
 * The registry-settle pass upgrades lower-tier context windows; the deferred boot
 * build never breaks boot.
 * Harness: real registry singleton over a fake runtime (see registry-singleton-seam.test.ts).
 * See change: authoritative-context-window (test-plan #X1, #X5).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { InternalRegistry } from "../model-proxy/internal-registry.js";
import * as singleton from "../model-proxy/registry-singleton.js";
import { _setRuntimeModuleLoaderForTests } from "../model-proxy/server-model-runtime.js";
import { getSettledModelWindows } from "../model-proxy/settled-model-windows.js";
import { startContextWindowSettlePass } from "../session/context-window-settle.js";
import { createMemorySessionManager } from "../session/memory-session-manager.js";

const M = "anthropic/claude-haiku-4-5";
const tick = () => new Promise((r) => setTimeout(r, 20));

const model = {
  id: "claude-haiku-4-5", name: "Haiku", provider: "anthropic", api: "anthropic-messages", baseUrl: "https://a",
  reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1_000_000, maxTokens: 8192,
};
const fakeRuntime = () => ({
  getProviders: () => [{ id: "anthropic" }],
  getModels: (p?: string) => (!p || p === "anthropic" ? [model] : []),
  getProvider: () => ({ id: "anthropic" }),
  getAuth: vi.fn(async () => ({ auth: { apiKey: "k" } })),
  streamSimple: vi.fn(() => (async function* () {})()),
  registerProvider: vi.fn(),
  unregisterProvider: vi.fn(),
  checkAuth: vi.fn(async () => undefined),
});

afterEach(() => {
  vi.restoreAllMocks();
  _setRuntimeModuleLoaderForTests(null);
  singleton.disposeModelRegistry();
});

describe("registry settle pass", () => {
  it("X1: nothing happens before registryIdle; then heuristic and untagged sessions become registry 1M once, the bridge one is untouched", async () => {
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => fakeRuntime() } }));
    singleton.disposeModelRegistry();
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    vi.spyOn(InternalRegistry.prototype, "discover").mockImplementation(async () => { await gate; });

    const sessionManager = createMemorySessionManager();
    const seed = (id: string, extra: Record<string, unknown>) => {
      sessionManager.register({ id, cwd: "/r", source: "cli", startedAt: 1, model: M } as any);
      sessionManager.update(id, { model: M, ...extra } as any);
    };
    seed("heur", { contextWindow: 200_000, contextWindowSource: "heuristic", contextWindowModel: M });
    seed("untagged", { contextWindow: 200_000, contextWindowModel: M });
    seed("bridge", { contextWindow: 400_000, contextWindowSource: "bridge", contextWindowModel: M });

    const update = vi.spyOn(sessionManager, "update");
    const broadcast = vi.fn();
    startContextWindowSettlePass({ sessionManager, broadcastSessionUpdated: broadcast, defer: (fn) => { fn(); return undefined; } });
    await tick();
    // The deferred build ran, but discovery is pending: no snapshot, no pass.
    expect(getSettledModelWindows()).toBeNull();
    expect(broadcast).not.toHaveBeenCalled();

    release();
    await tick();

    for (const id of ["heur", "untagged"]) {
      expect(sessionManager.get(id)).toMatchObject({ contextWindow: 1_000_000, contextWindowSource: "registry", contextWindowModel: M });
    }
    expect(sessionManager.get("bridge")).toMatchObject({ contextWindow: 400_000, contextWindowSource: "bridge" });
    expect(update.mock.calls.map((c) => c[0]).sort()).toEqual(["heur", "untagged"]);
    expect(broadcast.mock.calls.map((c) => c[0]).sort()).toEqual(["heur", "untagged"]);

    // A second settle with nothing to change persists and broadcasts nothing more.
    await singleton.refreshModelRegistry();
    await tick();
    expect(broadcast).toHaveBeenCalledTimes(2);
  });

  it("X5: a deferred registry build that rejects is logged and boot completes; sessions keep their values", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const sessionManager = createMemorySessionManager();
    sessionManager.register({ id: "s", cwd: "/r", source: "cli", startedAt: 1, model: M } as any);
    sessionManager.update("s", { contextWindow: 200_000, contextWindowSource: "heuristic", contextWindowModel: M } as any);
    const broadcast = vi.fn();

    expect(() =>
      startContextWindowSettlePass({
        sessionManager,
        broadcastSessionUpdated: broadcast,
        subscribe: () => () => {},
        hasSettled: () => false,
        buildRegistry: () => Promise.reject(new Error("registry boom")),
        defer: (fn) => { fn(); return undefined; },
      }),
    ).not.toThrow();
    await tick();

    expect(err).toHaveBeenCalled();
    expect(String(err.mock.calls[0])).toContain("registry boom");
    expect(sessionManager.get("s")).toMatchObject({ contextWindow: 200_000, contextWindowSource: "heuristic" });
    expect(broadcast).not.toHaveBeenCalled();
  });
});
