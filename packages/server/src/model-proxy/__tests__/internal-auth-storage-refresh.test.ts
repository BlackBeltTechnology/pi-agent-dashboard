/**
 * `InternalAuthStorage` — the auth facade over the model runtime.
 *
 * Driven against a REAL pi-ai `Models` collection over the REAL
 * `DashboardCredentialStore` and a real `auth.json` in the per-file tmp $HOME
 * (`pi-models-fixture.ts`). Only the provider's OAuth `refresh` is faked.
 *
 * Covers test-plan #X2 (one refresh under concurrency), #X10 (a failed
 * refresh is attempted once and shared), #X14 (a cancelled request returns
 * promptly but a STARTED refresh completes and persists — pi >= 1.1.0 — and is
 * shared, never repeated) and the facade half of #E6 (named
 * missing-OAuth-capability error, api-key providers unaffected).
 *
 * Supersedes the pi 0.84.0 refresh-internals suite: refresh signal, timeout
 * and credential mapping now live in pi's `resolveStoredOAuth`, not here.
 *
 * See change: collapse-model-proxy-onto-modelruntime (D1, D5).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAuthJson } from "../../auth/provider-auth-storage.js";
import { type FakeRefresh, piModelsOver } from "../../__tests__/helpers/pi-models-fixture.js";
import { InternalAuthStorage, MissingOAuthCapabilityError } from "../internal-auth-storage.js";

const AUTH_DIR = path.join(os.homedir(), ".pi", "agent");
const AUTH_PATH = path.join(AUTH_DIR, "auth.json");
const HOUR = 3_600_000;

const sha = () => createHash("sha256").update(fs.readFileSync(AUTH_PATH)).digest("hex");
const expired = () => ({ type: "oauth" as const, access: "old-a", refresh: "r-old", expires: Date.now() - 1 });
const minted = (access: string) => ({ type: "oauth" as const, access, refresh: "r-new", expires: Date.now() + HOUR });

function writeAuth(data: Record<string, unknown>): void {
  fs.writeFileSync(AUTH_PATH, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function facade(refresh: FakeRefresh, extra: { apiKey?: string[]; bare?: string[] } = {}) {
  const { models } = piModelsOver({ oauth: { anthropic: refresh }, ...extra });
  return new InternalAuthStorage(models as never);
}

const model = { provider: "anthropic", id: "claude", headers: { "X-Org": "a" } };

beforeEach(() => {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.rmSync(AUTH_PATH, { force: true });
  fs.rmSync(`${AUTH_PATH}.lock`, { recursive: true, force: true });
});

describe("facade auth resolution", () => {
  it("returns the runtime-resolved credential with the model's own headers", async () => {
    writeAuth({ anthropic: { type: "oauth", access: "live-a", refresh: "r", expires: Date.now() + HOUR } });
    const storage = facade(async () => minted("never"));
    await expect(storage.getApiKeyAndHeaders(model)).resolves.toEqual({
      apiKey: "live-a",
      headers: { "X-Org": "a" },
    });
  });

  it("X2: two parallel requests with an expiring credential call refresh exactly once", async () => {
    writeAuth({ anthropic: expired() });
    const d = deferred<unknown>();
    const refresh = vi.fn(() => d.promise);
    const storage = facade(refresh);

    const a = storage.getApiKeyAndHeaders(model);
    const b = storage.getApiKeyAndHeaders(model);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    d.resolve(minted("shared-a"));

    const [ra, rb] = await Promise.all([a, b]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(ra.apiKey).toBe("shared-a");
    expect(rb.apiKey).toBe("shared-a");
  });

  it("X10: a rejected refresh is attempted once and both requests fail with that error", async () => {
    writeAuth({ anthropic: expired() });
    const d = deferred<unknown>();
    const refresh = vi.fn(() => d.promise);
    const storage = facade(refresh);

    const a = storage.getApiKeyAndHeaders(model).catch((e: Error) => e);
    const b = storage.getApiKeyAndHeaders(model).catch((e: Error) => e);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    d.reject(new Error("invalid_grant"));

    const [ea, eb] = await Promise.all([a, b]);
    expect(refresh).toHaveBeenCalledTimes(1);
    for (const e of [ea, eb]) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message).toMatch(/invalid_grant/);
    }
  });

  it("X14: aborting the initiating request rejects it promptly; the started refresh completes, persists, and is shared (pi >= 1.1.0)", async () => {
    writeAuth({ anthropic: expired() });
    const d = deferred<unknown>();
    let refreshSignal: AbortSignal | undefined;
    const refresh = vi.fn((_c: unknown, signal: AbortSignal) => {
      refreshSignal = signal;
      return d.promise;
    });
    const storage = facade(refresh);
    const controller = new AbortController();

    const pending = storage.getApiKeyAndHeaders(model, controller.signal).catch((e: Error) => e);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    controller.abort();

    // The cancelled request does not wait for the provider...
    expect(await pending).toBeInstanceOf(Error);
    // ...and its abort never reaches the refresh (pi bounds it with its own timeout).
    expect(refreshSignal).toBeInstanceOf(AbortSignal);
    expect(refreshSignal?.aborted).toBe(false);

    // A request arriving while the refresh is still running joins it — no second refresh.
    const joiner = storage.getApiKeyAndHeaders(model);
    d.resolve(minted("ROTATED"));
    await expect(joiner).resolves.toMatchObject({ apiKey: "ROTATED" });
    expect(refresh).toHaveBeenCalledTimes(1);

    // The rotated credential was kept: the cancelled caller did not discard the only valid refresh token.
    expect(readAuthJson().anthropic).toMatchObject({ access: "ROTATED", refresh: "r-new" });
    await expect(storage.getApiKeyAndHeaders(model)).resolves.toMatchObject({ apiKey: "ROTATED" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("X14b: a refresh that fails after the initiator aborted persists nothing and is not retried by the cancelled caller", async () => {
    writeAuth({ anthropic: expired() });
    const before = sha();
    const d = deferred<unknown>();
    const refresh = vi.fn(() => d.promise);
    const storage = facade(refresh);
    const controller = new AbortController();

    const pending = storage.getApiKeyAndHeaders(model, controller.signal).catch((e: Error) => e);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    controller.abort();
    expect(await pending).toBeInstanceOf(Error);

    d.reject(new Error("invalid_grant"));
    await new Promise((r) => setTimeout(r, 50));
    expect(sha()).toBe(before);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("X14c: an already-aborted request starts no refresh", async () => {
    writeAuth({ anthropic: expired() });
    const refresh = vi.fn(async () => minted("never"));
    const storage = facade(refresh);
    const controller = new AbortController();
    controller.abort();

    await expect(storage.getApiKeyAndHeaders(model, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("one completion refreshes at most once (ship-it review rounds 2–3, B1)", () => {
  /** One completion as the proxy runs it: facade auth, then pi's `streamSimple` (which resolves auth again). */
  async function completion(storage: InternalAuthStorage, models: any): Promise<string | undefined> {
    const { apiKey } = await storage.getApiKeyAndHeaders(model);
    let stopReason: string | undefined;
    for await (const event of models.streamSimple(model, { messages: [{ role: "user", content: "hi", timestamp: 0 }] })) {
      stopReason = (event as { type: string }).type;
    }
    expect(stopReason).toBeDefined();
    return apiKey;
  }

  it("a refreshed token with < 5 min validity is not refreshed again by the completion's streamSimple", async () => {
    writeAuth({ anthropic: expired() });
    const refresh = vi.fn(async () => ({ type: "oauth" as const, access: "short-a", refresh: "r-new", expires: Date.now() + 3 * 60_000 }));
    const { models } = piModelsOver({ oauth: { anthropic: refresh } });
    const storage = new InternalAuthStorage(models as never);

    await expect(completion(storage, models)).resolves.toBe("short-a");
    expect(refresh).toHaveBeenCalledTimes(1);
    // The stream's own resolution saw the same, just-persisted token.
    await expect(models.getAuth(model, {})).resolves.toMatchObject({ auth: { apiKey: "short-a" } });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a just-persisted token that has already EXPIRED is refreshed again, never served", async () => {
    writeAuth({ anthropic: expired() });
    let n = 0;
    const refresh = vi.fn(async () => {
      n += 1;
      // First answer: a token that is already expired by the next resolution.
      return n === 1
        ? { type: "oauth" as const, access: "stale-a", refresh: "r1", expires: Date.now() - 1 }
        : { type: "oauth" as const, access: "fresh-a", refresh: "r2", expires: Date.now() + 3_600_000 };
    });
    const { models } = piModelsOver({ oauth: { anthropic: refresh } });
    const storage = new InternalAuthStorage(models as never);

    await storage.getApiKeyAndHeaders(model);
    // Inside the debounce window, but the stored token is expired → refresh.
    await expect(models.getAuth(model, {})).resolves.toMatchObject({ auth: { apiKey: "fresh-a" } });
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});

describe("a joined request is not failed by someone else's disconnect (audit)", () => {
  it("initiator aborts mid-refresh; a still-connected joiner resolves through the SAME refresh", async () => {
    writeAuth({ anthropic: expired() });
    const d = deferred<unknown>();
    const refresh = vi.fn(() => d.promise);
    const storage = facade(refresh);
    const initiator = new AbortController();

    const first = storage.getApiKeyAndHeaders(model, initiator.signal).catch((e: Error) => e);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const joiner = storage.getApiKeyAndHeaders(model);
    initiator.abort();

    expect(await first).toBeInstanceOf(Error);
    d.resolve(minted("shared-a"));
    await expect(joiner).resolves.toMatchObject({ apiKey: "shared-a" });
    // One refresh only: a second concurrent attempt would reuse an already-rotated refresh token.
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a joiner's own abort ends its wait without aborting the shared refresh", async () => {
    writeAuth({ anthropic: expired() });
    const d = deferred<unknown>();
    const refresh = vi.fn(() => d.promise);
    const storage = facade(refresh);

    const first = storage.getApiKeyAndHeaders(model);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    const own = new AbortController();
    const joiner = storage.getApiKeyAndHeaders(model, own.signal).catch((e: Error) => e);
    own.abort();
    expect(await joiner).toBeDefined();

    d.resolve(minted("first-a"));
    await expect(first).resolves.toMatchObject({ apiKey: "first-a" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("missing OAuth capability (E6, facade half)", () => {
  it("names the provider instead of a TypeError or a silent undefined", async () => {
    writeAuth({
      noauth: { type: "oauth", access: "a", refresh: "r", expires: Date.now() + HOUR },
      openai: { type: "api_key", key: "sk-openai" },
    });
    const storage = facade(async () => minted("x"), { apiKey: ["openai"], bare: ["noauth"] });

    const err = await storage.getApiKeyAndHeaders({ provider: "noauth", id: "m" }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(MissingOAuthCapabilityError);
    expect(err).not.toBeInstanceOf(TypeError);
    expect((err as Error).message).toMatch(/missing OAuth capability/);
    expect(storage.getMissingOAuthProviders()).toEqual(["noauth"]);

    // api-key providers keep routing.
    await expect(storage.getApiKeyAndHeaders({ provider: "openai", id: "gpt" })).resolves.toMatchObject({
      apiKey: "sk-openai",
    });
  });

  it("no stored credential → a named 'No credentials' error, never an ambient key", async () => {
    writeAuth({});
    const storage = facade(async () => minted("x"), { apiKey: ["openai"] });
    await expect(storage.getApiKeyAndHeaders({ provider: "openai", id: "gpt" })).rejects.toThrow(/No credentials/);
  });
});

// See change: update-pi-core-1-11-adopt-apis (test-plan #X2).
describe("header-only OAuth through the proxy's stream function", () => {
  it("the upstream request carries the provider's own Authorization header, with no key", async () => {
    const http = await import("node:http");
    const { createRealRuntime } = await import("../../__tests__/helpers/pi-models-fixture.js");
    const { _setRuntimeModuleLoaderForTests } = await import("../server-model-runtime.js");
    const singleton = await import("../registry-singleton.js");
    const { createProvider } = (await import("@earendil-works/pi-ai")) as unknown as { createProvider: (input: unknown) => unknown };
    // Not re-exported by the package root; the `./api/*` subpath is public.
    const { openAICompletionsApi } = (await import("@earendil-works/pi-ai/api/openai-completions.lazy" as string)) as { openAICompletionsApi: () => unknown };

    const authorization: Array<string | undefined> = [];
    const server = http.createServer((req, res) => {
      authorization.push(req.headers.authorization);
      const chunk = { id: "c", object: "chat.completion.chunk", created: 1, model: "m1", choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }] };
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const model = {
      id: "m1", name: "m1", provider: "header-only", api: "openai-completions",
      baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`,
      reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8192, maxTokens: 64,
    };
    writeAuth({ "header-only": { type: "oauth", access: "tok-1", refresh: "r", expires: Date.now() + HOUR } });
    const runtime = await createRealRuntime();
    (runtime as unknown as { registerNativeProvider(p: unknown): void }).registerNativeProvider(
      createProvider({
        id: "header-only",
        auth: {
          oauth: {
            name: "Header only",
            login: async () => { throw new Error("unused"); },
            refresh: async (c: unknown) => c,
            toAuth: async (c: { access: string }) => ({ headers: { Authorization: `Bearer ${c.access}` } }),
          },
        },
        models: [model],
        api: openAICompletionsApi(),
      }),
    );
    _setRuntimeModuleLoaderForTests(async () => ({ ModelRuntime: { create: async () => runtime } }) as never);
    singleton.disposeModelRegistry();
    try {
      await singleton.getModelRegistry();
      const stream = singleton.getStreamSimpleFn();
      if (!stream) throw new Error("streamSimple not available");
      const events: Array<{ type: string; error?: { errorMessage?: string } }> = [];
      for await (const event of stream(model, { messages: [{ role: "user", content: "hi", timestamp: 0 }] })) events.push(event);
      const last = events.at(-1);
      expect(last?.type, last?.error?.errorMessage).toBe("done");
      expect(authorization).toEqual(["Bearer tok-1"]);
    } finally {
      _setRuntimeModuleLoaderForTests(null);
      singleton.disposeModelRegistry();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
