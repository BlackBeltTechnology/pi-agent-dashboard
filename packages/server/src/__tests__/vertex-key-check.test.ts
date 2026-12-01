/**
 * Vertex API-key check after a save (test-plan X1–X5 + task 2.8 list).
 * See change: add-provider-env-config (D8).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateReadiness } from "../auth/provider-readiness.js";
import { _resetKeyChecksForTests, keyCheckSnapshot, startVertexKeyCheck } from "../auth/vertex-key-check.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";

const authDir = path.join(os.homedir(), ".pi", "agent");
const authPath = path.join(authDir, "auth.json");
const KEY = "AIzaSECRETKEYVALUE123";
let before: string | null;
let logs: string[];

beforeEach(() => {
  fs.mkdirSync(authDir, { recursive: true });
  before = fs.existsSync(authPath) ? fs.readFileSync(authPath, "utf-8") : null;
  fs.rmSync(authPath, { force: true });
  _resetKeyChecksForTests();
  invalidateReadiness();
  logs = [];
  vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(" ")); });
  vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(" ")); });
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(" ")); });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  if (before === null) fs.rmSync(authPath, { force: true });
  else fs.writeFileSync(authPath, before);
});

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

async function app(fetchImpl: typeof fetch, timeoutMs?: number) {
  const a = Fastify({ logger: false });
  registerProviderAuthRoutes(a, {
    piGateway: { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any,
    browserGateway: {} as any,
    oauthRegistry: [],
    oauthReady: Promise.resolve(),
    keyCheck: { fetch: fetchImpl, ...(timeoutMs ? { timeoutMs } : {}) },
  });
  await a.ready();
  return a;
}
const putKey = (a: Awaited<ReturnType<typeof app>>, key: string) =>
  a.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "google-vertex", key } });
const statusRow = async (a: Awaited<ReturnType<typeof app>>) =>
  (await a.inject({ method: "GET", url: "/api/provider-auth/status" })).json().find((r: { id: string }) => r.id === "google-vertex");
const settle = () => new Promise((r) => setTimeout(r, 10));

describe("Vertex key check", () => {
  it("X1: PUT resolves before fetch; 401 → failed with Google's message; key stays stored; no key in logs", async () => {
    const d = deferred<Response>();
    const fetchSpy = vi.fn((_u: string, _i?: RequestInit) => d.promise);
    const a = await app(fetchSpy as unknown as typeof fetch);
    const res = await putKey(a, KEY);
    expect(res.statusCode).toBe(200);
    expect(res.json().row.keyCheck).toEqual({ state: "pending" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toMatch(/^https:\/\/aiplatform\.googleapis\.com\/v1\/publishers\/google\/models\/[^/]+:countTokens\?key=/);
    expect(init?.redirect).toBe("manual");
    d.resolve(new Response(JSON.stringify({ error: { code: 401, message: "API keys are not supported by this API." } }), { status: 401 }));
    await settle();
    expect((await statusRow(a)).keyCheck).toEqual({ state: "failed", status: 401, message: "API keys are not supported by this API." });
    expect(JSON.parse(fs.readFileSync(authPath, "utf-8"))["google-vertex"].key).toBe(KEY);
    expect(logs.join("\n")).not.toContain(KEY);
  });

  it("X2: a fetch that never answers → failed with a timeout message; key stored", async () => {
    const a = await app((() => new Promise(() => {})) as unknown as typeof fetch, 50);
    await putKey(a, KEY);
    await new Promise((r) => setTimeout(r, 120));
    const row = await statusRow(a);
    expect(row.keyCheck.state).toBe("failed");
    expect(row.keyCheck.message).toMatch(/did not answer/);
    expect(row.maskedKey).toBeTruthy();
  });

  it("X3: 200 and 404 → ok", async () => {
    for (const status of [200, 404]) {
      _resetKeyChecksForTests();
      const a = await app((async () => new Response("{}", { status })) as unknown as typeof fetch);
      await putKey(a, KEY);
      await settle();
      expect((await statusRow(a)).keyCheck).toEqual({ state: "ok" });
    }
  });

  it("X4: a 302 is not followed; judged by status only; one request", async () => {
    const f = vi.fn(async () => new Response(null, { status: 302, headers: { location: "https://evil.example/" } }));
    const a = await app(f as unknown as typeof fetch);
    await putKey(a, KEY);
    await settle();
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown[])[1]).toMatchObject({ redirect: "manual" });
    expect((await statusRow(a)).keyCheck).toEqual({ state: "ok" });
  });

  it("X5: an older result never overwrites a newer save; DELETE clears", async () => {
    const slow = deferred<Response>();
    const calls: number[] = [];
    let n = 0;
    const f = (async () => {
      const i = n++;
      calls.push(i);
      if (i === 0) return slow.promise;
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const a = await app(f);
    await putKey(a, `${KEY}A`);
    await putKey(a, `${KEY}B`);
    await settle();
    expect((await statusRow(a)).keyCheck).toEqual({ state: "ok" });
    slow.resolve(new Response(JSON.stringify({ error: { message: "bad" } }), { status: 401 }));
    await settle();
    expect((await statusRow(a)).keyCheck).toEqual({ state: "ok" });
    await a.inject({ method: "DELETE", url: "/api/provider-auth/google-vertex" });
    expect(keyCheckSnapshot().has("google-vertex")).toBe(false);
  });

  it("network error → failed; non-Vertex providers are never checked", async () => {
    await startVertexKeyCheck("google-vertex", KEY, "m", { fetch: (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch });
    expect(keyCheckSnapshot().get("google-vertex")).toEqual({ state: "failed", message: "Could not reach Google" });
    const f = vi.fn();
    const a = await app(f as unknown as typeof fetch);
    await a.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "openai", key: "sk" } });
    expect(f).not.toHaveBeenCalled();
  });
});
