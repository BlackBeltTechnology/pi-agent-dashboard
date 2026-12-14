/**
 * `refreshModelRegistry()` coalescing and `registryIdle()` readiness
 * (test-plan #X8, #X10).
 *
 * Harness glue (fake runtime, `InternalRegistry` over it) follows
 * `__tests__/internal-registry.test.ts` and `exit-barrier-call-sites.test.ts`:
 * the pi runtime is replaced through `_setRuntimeModuleLoaderForTests`, the
 * credential file lives under the sandboxed `$HOME`.
 *
 * See change: add-provider-completion-test (D6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InternalRegistry } from "../internal-registry.js";
import * as singleton from "../registry-singleton.js";
import { _setRuntimeModuleLoaderForTests } from "../server-model-runtime.js";

const AUTH_DIR = path.join(os.homedir(), ".pi", "agent");
const AUTH_PATH = path.join(AUTH_DIR, "auth.json");

const anthropicModel = {
  id: "claude-haiku-4-5",
  name: "Claude Haiku",
  provider: "anthropic",
  api: "anthropic-messages",
  baseUrl: "https://api.anthropic.com",
  reasoning: false,
  input: ["text"],
  cost: { input: 1, output: 5, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 200000,
  maxTokens: 8192,
};

function fakeRuntime() {
  return {
    getProviders: () => [{ id: "anthropic" }],
    getModels: (provider?: string) => (!provider || provider === "anthropic" ? [anthropicModel] : []),
    getProvider: () => ({ id: "anthropic", auth: { oauth: {} } }),
    getAuth: vi.fn(async () => ({ auth: { apiKey: "k" } })),
    streamSimple: vi.fn(() => (async function* () {})()),
    registerProvider: vi.fn(),
    unregisterProvider: vi.fn(),
    checkAuth: vi.fn(async () => undefined),
  };
}

function deferred<T = void>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const tick = () => new Promise((r) => setTimeout(r, 15));
const writeAuth = (auth: Record<string, unknown>) => fs.writeFileSync(AUTH_PATH, JSON.stringify(auth), { mode: 0o600 });

let agentDir: string;
const prevAgentDir = process.env.PI_CODING_AGENT_DIR;

beforeEach(() => {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.rmSync(AUTH_PATH, { force: true });
  agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "registry-refresh-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
});
afterEach(() => {
  vi.restoreAllMocks();
  singleton.disposeModelRegistry();
  _setRuntimeModuleLoaderForTests(null);
  fs.rmSync(AUTH_PATH, { force: true });
  fs.rmSync(agentDir, { recursive: true, force: true });
  if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
});

describe("refreshModelRegistry coalescing (X8)", () => {
  it("two calls during a running refresh share exactly one more run, which reads the post-call auth.json", async () => {
    const runtime = fakeRuntime();
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }));
    await singleton.getModelRegistry();
    await singleton.registryIdle();

    const events: string[] = [];
    const gate = deferred();
    let runs = 0;
    let sawAnthropicInRun2: boolean | undefined;
    const original = InternalRegistry.prototype.refresh;
    vi.spyOn(InternalRegistry.prototype, "refresh").mockImplementation(async function (this: InternalRegistry) {
      const id = ++runs;
      events.push(`start${id}`);
      if (id === 1) await gate.promise;
      await original.call(this);
      if (id === 2) sawAnthropicInRun2 = (await this.getAvailable()).some((m: any) => m.provider === "anthropic");
      events.push(`end${id}`);
    });

    const first = singleton.refreshModelRegistry();
    await tick();
    expect(events).toEqual(["start1"]);

    writeAuth({ anthropic: { type: "api_key", key: "sk-late" } }); // written after R1 began
    const lateA = singleton.refreshModelRegistry().then(() => events.push("lateA"));
    const lateB = singleton.refreshModelRegistry().then(() => events.push("lateB"));
    await tick();
    expect(events).toEqual(["start1"]); // run 2 waits for run 1

    gate.resolve();
    await Promise.all([first, lateA, lateB]);

    expect(runs).toBe(2);
    expect(events.slice(0, 4)).toEqual(["start1", "end1", "start2", "end2"]);
    expect(events.slice(4).sort()).toEqual(["lateA", "lateB"]);
    expect(sawAnthropicInRun2).toBe(true);
  });

  it("a call with no run in flight starts one immediately", async () => {
    const runtime = fakeRuntime();
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }));
    await singleton.getModelRegistry();
    await singleton.registryIdle();
    const spy = vi.spyOn(InternalRegistry.prototype, "refresh");

    await singleton.refreshModelRegistry();
    await singleton.refreshModelRegistry();

    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("is still a no-op before the registry is built", async () => {
    const spy = vi.spyOn(InternalRegistry.prototype, "refresh");
    await singleton.refreshModelRegistry();
    expect(spy).not.toHaveBeenCalled();
  });

  it("registryIdle waits for a running and a queued refresh", async () => {
    const runtime = fakeRuntime();
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }));
    await singleton.getModelRegistry();
    await singleton.registryIdle();
    const gate = deferred();
    let runs = 0;
    const original = InternalRegistry.prototype.refresh;
    vi.spyOn(InternalRegistry.prototype, "refresh").mockImplementation(async function (this: InternalRegistry) {
      if (++runs === 1) await gate.promise;
      await original.call(this);
    });
    void singleton.refreshModelRegistry().catch((err) => console.error("[registry-refresh.test]", err));
    void singleton.refreshModelRegistry().catch((err) => console.error("[registry-refresh.test]", err));
    let idle = false;
    const idlePromise = singleton.registryIdle().then(() => {
      idle = true;
    });
    await tick();
    expect(idle).toBe(false);
    gate.resolve();
    await idlePromise;
    expect(runs).toBe(2);
  });
});

describe("registryIdle readiness (X10)", () => {
  it("does not resolve while init is paused before loadBlocks; the answer then sees block data", async () => {
    // A models.json block whose apiKey implies a credential for `anthropic` (no auth.json entry).
    fs.writeFileSync(path.join(agentDir, "models.json"), JSON.stringify({ providers: { anthropic: { apiKey: "sk-block" } } }));
    const runtime = fakeRuntime();
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }));
    const gate = deferred();
    const original = InternalRegistry.prototype.loadBlocks;
    vi.spyOn(InternalRegistry.prototype, "loadBlocks").mockImplementation(async function (this: InternalRegistry) {
      await gate.promise;
      return original.call(this);
    });

    const init = singleton.getModelRegistry();
    await tick();
    // The half-built registry is already published: a plain getModelRegistry() answers early.
    const half = await singleton.getModelRegistry();
    expect((await half.getAvailable()).some((m: any) => m.provider === "anthropic")).toBe(false);

    const answered = singleton.registryIdle().then(async () => {
      const stream = singleton.getStreamSimpleFn();
      if (!stream) throw new Error("no stream fn");
      stream(anthropicModel, {}, {});
    });
    await tick();
    expect(runtime.streamSimple).not.toHaveBeenCalled();

    gate.resolve();
    await init;
    await answered;

    expect(runtime.streamSimple).toHaveBeenCalledTimes(1);
    const registry = await singleton.getModelRegistry();
    expect((await registry.getAvailable()).some((m: any) => m.provider === "anthropic")).toBe(true);
  });

  it("waits for the initial discover as well", async () => {
    const runtime = fakeRuntime();
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }));
    const gate = deferred();
    vi.spyOn(InternalRegistry.prototype, "discover").mockImplementation(async () => {
      await gate.promise;
      return [] as never;
    });
    await singleton.getModelRegistry();
    let idle = false;
    const p = singleton.registryIdle().then(() => {
      idle = true;
    });
    await tick();
    expect(idle).toBe(false);
    gate.resolve();
    await p;
    expect(idle).toBe(true);
  });
});
