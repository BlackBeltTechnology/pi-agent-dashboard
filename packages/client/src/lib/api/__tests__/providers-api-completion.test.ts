/**
 * `testProviderCompletion` / `fetchTestModels` — POST /api/provider-auth/test and
 * GET /api/provider-auth/test-models over fetch fixtures; neither ever throws.
 * See change: add-provider-completion-test (task 5.1).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { setGlobalApiBase } from "../api-context.js";
import { fetchTestModels, testProviderCompletion } from "../providers-api.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  setGlobalApiBase("");
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("testProviderCompletion", () => {
  it("POSTs { source, id } with no model and returns the answer", async () => {
    const answer = { ok: true, outcome: "ok", provider: "anthropic", model: "claude-haiku-4-5", latencyMs: 820, testedAt: 1 };
    const fetchSpy = vi.fn(async () => json(answer));
    globalThis.fetch = fetchSpy as typeof fetch;
    const result = await testProviderCompletion("auth", "anthropic");
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/api\/provider-auth\/test$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ source: "auth", id: "anthropic" });
    expect(result).toEqual({ ok: true, result: answer });
  });

  it("includes the chosen model in the body", async () => {
    const fetchSpy = vi.fn(async () => json({ ok: true, outcome: "ok", provider: "local-llm", testedAt: 1 }));
    globalThis.fetch = fetchSpy as typeof fetch;
    await testProviderCompletion("custom", "local-llm", "qwen2.5-coder:7b");
    const [, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ source: "custom", id: "local-llm", model: "qwen2.5-coder:7b" });
  });

  it("returns a failed outcome answer (HTTP 200) as a result, not an error", async () => {
    const answer = { ok: false, outcome: "auth-rejected", provider: "openai", status: 401, error: "bad key", testedAt: 1 };
    globalThis.fetch = vi.fn(async () => json(answer)) as typeof fetch;
    expect(await testProviderCompletion("auth", "openai")).toEqual({ ok: true, result: answer });
  });

  it("maps a non-2xx response to an error result", async () => {
    globalThis.fetch = vi.fn(async () => json({ error: "No such provider" }, 404)) as typeof fetch;
    expect(await testProviderCompletion("auth", "x")).toEqual({ ok: false, error: "No such provider" });
  });

  it("maps a non-JSON body to an error result without throwing", async () => {
    globalThis.fetch = vi.fn(async () => new Response("<html>gateway</html>", { status: 502, headers: { "content-type": "text/html" } })) as typeof fetch;
    const result = await testProviderCompletion("auth", "x");
    expect(result.ok).toBe(false);
  });

  it("maps a network failure to an error result without throwing", async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error("offline"); }) as typeof fetch;
    expect(await testProviderCompletion("custom", "x")).toEqual({ ok: false, error: "offline" });
  });
});

describe("fetchTestModels", () => {
  it("GETs the percent-encoded query and returns the picker data", async () => {
    const data = { auto: { model: "llama3.2:3b", why: "first listed" }, models: ["llama3.2:3b", "mistral:7b"] };
    const fetchSpy = vi.fn(async () => json(data));
    globalThis.fetch = fetchSpy as typeof fetch;
    const result = await fetchTestModels("custom", "a/b");
    const [url] = fetchSpy.mock.calls[0] as unknown as [string];
    expect(url).toMatch(/\/api\/provider-auth\/test-models\?source=custom&id=a%2Fb$/);
    expect(result).toEqual({ ok: true, data });
  });

  it("maps a non-2xx response to an error result", async () => {
    globalThis.fetch = vi.fn(async () => json({ error: "nope" }, 404)) as typeof fetch;
    expect(await fetchTestModels("auth", "x")).toEqual({ ok: false, error: "nope" });
  });

  it("maps a malformed body to an error result", async () => {
    globalThis.fetch = vi.fn(async () => json({ models: "not-a-list" })) as typeof fetch;
    const result = await fetchTestModels("auth", "x");
    expect(result.ok).toBe(false);
  });

  it("maps a network failure to an error result without throwing", async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error("offline"); }) as typeof fetch;
    expect(await fetchTestModels("auth", "x")).toEqual({ ok: false, error: "offline" });
  });
});
