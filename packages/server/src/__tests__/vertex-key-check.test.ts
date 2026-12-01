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

  it("X3: 200 → ok (a 404 is now a failure, see E33)", async () => {
    for (const status of [200]) {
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

// See change: add-provider-advanced-settings (test-plan #E32, #E33).
describe("Vertex key check follows the effective baseUrl", () => {
  const GLOBAL = "https://aiplatform.googleapis.com/v1/projects/p/locations/global";
  const REGION = "https://europe-west4-aiplatform.googleapis.com/v1/projects/p/locations/europe-west4";

  it("E32: empty, global form and regional form are contacted; a custom host never is", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => { urls.push(u); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    for (const baseUrl of ["", GLOBAL, REGION]) {
      await startVertexKeyCheck("google-vertex", KEY, "m", { fetch: f, baseUrl });
      expect(keyCheckSnapshot().get("google-vertex")).toEqual({ state: "ok" });
    }
    expect(urls[0]).toMatch(/^https:\/\/aiplatform\.googleapis\.com\/v1\/publishers\/google\/models\/m:countTokens\?key=/);
    expect(urls[1]).toMatch(/^https:\/\/aiplatform\.googleapis\.com\/v1\/projects\/p\/locations\/global\/publishers\/google\/models\/m:countTokens\?key=/);
    expect(urls[2]).toMatch(/^https:\/\/europe-west4-aiplatform\.googleapis\.com\/v1\/projects\/p\/locations\/europe-west4\/publishers\/google\/models\/m:countTokens\?key=/);

    const custom = vi.fn();
    for (const baseUrl of ["https://llm-proxy.example/vertex/v1", "https://aiplatform.googleapis.com.evil.example/v1", "http://aiplatform.googleapis.com/v1"]) {
      await startVertexKeyCheck("google-vertex", KEY, "m", { fetch: custom as unknown as typeof fetch, baseUrl });
      expect(keyCheckSnapshot().get("google-vertex")).toEqual({ state: "not_checked" });
    }
    expect(custom).not.toHaveBeenCalled();
  });

  it("E33: 401, 403, 404, timeout, network error → failed; 200 → passed", async () => {
    const answer = (status: number, message: string) =>
      (async () => new Response(JSON.stringify({ error: { message } }), { status })) as unknown as typeof fetch;
    const run = async (f: typeof fetch, timeoutMs?: number) => {
      await startVertexKeyCheck("google-vertex", KEY, "m", { fetch: f, ...(timeoutMs ? { timeoutMs } : {}) });
      return keyCheckSnapshot().get("google-vertex");
    };
    expect(await run(answer(401, "unauth"))).toMatchObject({ state: "failed", status: 401, message: "unauth" });
    expect(await run(answer(403, "denied"))).toMatchObject({ state: "failed", status: 403, message: "denied" });
    const nf = await run(answer(404, "Publisher Model was not found"));
    expect(nf).toMatchObject({ state: "failed", status: 404 });
    expect(nf?.message).toMatch(/model or region not available/i);
    expect(nf?.message).toContain("Publisher Model was not found");
    expect(await run((() => new Promise(() => {})) as unknown as typeof fetch, 30)).toMatchObject({ state: "failed" });
    expect(await run((async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch)).toEqual({ state: "failed", message: "Could not reach Google" });
    expect(await run(answer(200, "ok"))).toEqual({ state: "ok" });
  });

  it("the save route passes the stored models.json baseUrl to the check", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-vkc-"));
    const prev = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = dir;
    fs.writeFileSync(path.join(dir, "models.json"), JSON.stringify({ providers: { "google-vertex": { baseUrl: "https://llm-proxy.example/vertex/v1" } } }));
    try {
      const f = vi.fn();
      const a = await app(f as unknown as typeof fetch);
      await putKey(a, KEY);
      await settle();
      expect(f).not.toHaveBeenCalled();
      expect((await statusRow(a)).keyCheck).toEqual({ state: "not_checked" });
    } finally {
      if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = prev;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
