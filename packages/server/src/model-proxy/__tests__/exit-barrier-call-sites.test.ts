/**
 * The two production sites that start runtime auth work are gated by the exit
 * barrier, and no third site exists. Pins test-plan #E1 and #T6.
 * See change: settle-server-credential-writes-on-exit.
 *
 * @structural-pin T6 stays-small guard: a new `.getAuth(`/`.streamSimple(` caller outside the two gated sites would start runtime auth work the exit barrier neither refuses nor waits for; only a source scan sees a call site that has no test yet
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exitBarrier, ServerStoppingError } from "../../lifecycle/credential-exit-barrier.js";
import { InternalAuthStorage } from "../internal-auth-storage.js";
import * as singleton from "../registry-singleton.js";
import { _setRuntimeModuleLoaderForTests, runtimeCreateOptions } from "../server-model-runtime.js";
import { PackageSharedModelsStore } from "../shared-models-store.js";

const AUTH_DIR = path.join(os.homedir(), ".pi", "agent");
const AUTH_PATH = path.join(AUTH_DIR, "auth.json");
const model = { provider: "anthropic", id: "claude", headers: {} };

function spyRuntime() {
  return {
    getProviders: () => [{ id: "anthropic" }],
    getModels: () => [],
    getProvider: () => ({ id: "anthropic", auth: { oauth: {} } }),
    getAuth: vi.fn(async () => ({ auth: { apiKey: "k" } })),
    streamSimple: vi.fn(() => (async function* () {})()),
    registerProvider: vi.fn(),
    unregisterProvider: vi.fn(),
  };
}

beforeEach(() => {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.writeFileSync(AUTH_PATH, JSON.stringify({ anthropic: { type: "api_key", key: "sk" } }), { mode: 0o600 });
  exitBarrier.reopen();
});
afterEach(() => {
  exitBarrier.reopen();
  singleton.disposeModelRegistry();
  _setRuntimeModuleLoaderForTests(null);
  fs.rmSync(AUTH_PATH, { force: true });
});

describe("exit gate at the auth call sites", () => {
  it("E1: getApiKeyAndHeaders rejects ServerStoppingError without calling the runtime", async () => {
    const runtime = spyRuntime();
    const storage = new InternalAuthStorage(runtime as never);
    await expect(storage.getApiKeyAndHeaders(model)).resolves.toMatchObject({ apiKey: "k" });
    expect(runtime.getAuth).toHaveBeenCalledTimes(1);

    exitBarrier.closeGate();
    const err = await storage.getApiKeyAndHeaders(model).catch((e) => e);

    expect(err).toBeInstanceOf(ServerStoppingError);
    expect((err as ServerStoppingError).code).toBe("SERVER_STOPPING");
    expect(runtime.getAuth).toHaveBeenCalledTimes(1);
  });

  it("E1: a resolution in flight when the gate closes is tracked by the barrier", async () => {
    const runtime = spyRuntime();
    let release!: () => void;
    runtime.getAuth.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ auth: { apiKey: "rotated" } });
        }) as never,
    );
    const storage = new InternalAuthStorage(runtime as never);
    const call = storage.getApiKeyAndHeaders(model);
    await new Promise((r) => setImmediate(r));

    const settled = vi.fn();
    exitBarrier
      .settle(2000, () => {})
      .then(settled)
      .catch(() => {
        /* settle never rejects */
      });
    await new Promise((r) => setImmediate(r));
    expect(settled).not.toHaveBeenCalled();

    release();
    await expect(call).resolves.toMatchObject({ apiKey: "rotated" });
    await vi.waitFor(() => expect(settled).toHaveBeenCalled());
  });

  it("E1: getStreamSimpleFn()'s function throws ServerStoppingError without calling the runtime", async () => {
    const runtime = spyRuntime();
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }));
    await singleton.getModelRegistry();
    const fn = singleton.getStreamSimpleFn();
    if (!fn) throw new Error("streamSimple not available");

    fn(model, {}, {});
    expect(runtime.streamSimple).toHaveBeenCalledTimes(1);

    exitBarrier.closeGate();
    expect(() => fn(model, {}, {})).toThrow(ServerStoppingError);
    expect(runtime.streamSimple).toHaveBeenCalledTimes(1);
  });
});

describe("T6: only the audited sites start runtime auth work", () => {
  const SRC = path.resolve(__dirname, "../..");

  function sources(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...sources(full));
      else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) out.push(full);
    }
    return out;
  }

  it("`.getAuth(` / `.streamSimple(` appear only in internal-auth-storage.ts and registry-singleton.ts", () => {
    const hits = sources(SRC)
      .filter((f) => /\.(getAuth|streamSimple)\(/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(SRC, f).split(path.sep).join("/"))
      .sort();
    expect(hits).toEqual(["model-proxy/internal-auth-storage.ts", "model-proxy/registry-singleton.ts"]);
  });

  it("the runtime is still created with no model network and no refresh on create", () => {
    expect(runtimeCreateOptions({} as never)).toMatchObject({ allowModelNetwork: false, refreshOnCreate: false });
  });

  it("#E6 a store path adds the package-scoped models store, other options unchanged", () => {
    const opts = runtimeCreateOptions({} as never, "/x/models-store.json");
    expect(opts).toMatchObject({ modelsPath: null, refreshOnCreate: false, allowModelNetwork: false });
    expect(opts.modelsStore).toBeInstanceOf(PackageSharedModelsStore);
    expect(opts.modelsStore?.path).toBe("/x/models-store.json");
  });
});
