/**
 * ProviderAuthSection × completion test: the health pill on every connected row, Test, the inline
 * "Test with another model…" picker, the result line, and following a running test — over fetch fixtures.
 * Covers the spec scenarios of change add-provider-completion-test (tasks 5.2–5.5; test-plan #F1–#F6 at L1).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderAuthSection } from "../components/settings/ProviderAuthSection.js";
import { PROVIDER_AUTH_EVENT } from "../hooks/useProvidersReady.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NOW = Date.now();
const okAnswer = (over: Record<string, unknown> = {}) => ({ ok: true, outcome: "ok", provider: "p", model: "claude-haiku-4-5", latencyMs: 820, testedAt: NOW, ...over });

const ANTHROPIC = { id: "anthropic", name: "Anthropic (Claude Pro/Max)", flowType: "auth_code", authenticated: true, configured: true, subscription: true, expires: NOW + 6 * 86_400_000 };
const OPENAI = { id: "openai-api", name: "OpenAI (API Key)", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-pr...4f2a" };
const GOOGLE_ENV = { id: "google", name: "Google Gemini (API Key)", flowType: "api_key", authenticated: true, configured: true, source: "environment", envVar: "GEMINI_API_KEY" };
const VERTEX_AMBIENT = { id: "google-vertex", name: "Google Vertex AI", flowType: "api_key", authenticated: true, configured: true, ambient: true };
const LOCAL = { baseUrl: "http://localhost:11434/v1", apiKey: "***", api: "openai-completions" };

interface Script {
  statuses: Record<string, unknown>[];
  providers?: Record<string, unknown>;
  health?: Record<string, unknown>;
  completion?: Record<string, unknown>;
  testing?: Record<string, true>;
  /** POST /api/provider-auth/test handler. */
  test?: (body: { source: string; id: string; model?: string }) => Promise<Response> | Response;
  /** GET /api/provider-auth/test-models handler. */
  models?: (source: string, id: string) => Response;
  calls: { method: string; url: string; body?: unknown }[];
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function stub(script: Script) {
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    script.calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url.includes("/api/provider-auth/test-models")) {
      const q = new URL(url, "http://x").searchParams;
      return script.models ? script.models(q.get("source") ?? "", q.get("id") ?? "") : json({ auto: null, models: [] });
    }
    if (url.endsWith("/api/provider-auth/test")) return script.test ? script.test(JSON.parse(String(init?.body))) : json(okAnswer());
    if (url.includes("/api/provider-auth/status")) return json(script.statuses);
    if (url.includes("/api/provider-auth/catalogue-ready")) return json({ ready: true, fallback: false });
    if (url.includes("/api/provider-auth/legacy-provider-ids")) return json({ legacyProviderIds: [] });
    if (url.includes("/api/providers")) {
      return json({ success: true, providers: script.providers ?? {}, health: script.health ?? {}, completion: script.completion ?? {}, testing: script.testing ?? {} });
    }
    return json({});
  }));
}

async function mount(script: Script) {
  stub(script);
  const c = render(<ProviderAuthSection />);
  await waitFor(() => expect(c.container.querySelector('[data-testid="provider-row"]')).toBeTruthy());
  return c;
}

const row = (c: { container: HTMLElement }, id: string) => c.container.querySelector(`[data-testid="provider-row"][data-row-id="${id}"]`) as HTMLElement;
const pillOf = (r: HTMLElement) => r.querySelector('[data-testid="health-pill"]')?.textContent?.trim();
const testBody = (s: Script) => s.calls.filter((x) => x.url.endsWith("/api/provider-auth/test")).map((x) => x.body);

describe("pill on every connected row", () => {
  it("replaces the Subscription 'Connected' pill: untested rows read 'Not tested', tested rows the outcome", async () => {
    const s: Script = {
      calls: [],
      statuses: [ANTHROPIC, { ...OPENAI, completion: { ok: false, outcome: "auth-rejected", provider: "openai", model: "gpt-5-nano", status: 401, error: "bad", testedAt: NOW } }, { ...GOOGLE_ENV, testing: true }],
    };
    const c = await mount(s);
    expect(pillOf(row(c, "anthropic"))).toBe("Not tested");
    expect(pillOf(row(c, "openai-api"))).toBe("Key rejected · 401");
    expect(pillOf(row(c, "google"))).toBe("Testing…");
    expect(row(c, "anthropic").textContent).not.toContain("Connected");
  });

  it("copies and custom endpoints take their result from the sibling maps of GET /api/providers", async () => {
    const s: Script = {
      calls: [],
      statuses: [],
      providers: { "local-llm": LOCAL, "anthropic-work": { copyOf: "anthropic", displayName: "work" } },
      health: { "local-llm": { ok: true, modelCount: 7, testedAt: NOW } },
      completion: { "local-llm": okAnswer({ provider: "local-llm", model: "llama3.2:3b" }), "anthropic-work": okAnswer() },
    };
    const c = await mount(s);
    expect(pillOf(row(c, "local-llm"))).toBe("Responds");
    expect(pillOf(row(c, "anthropic-work"))).toBe("Responds");
  });

  it("custom row: a not-usable result keeps the probe pill and says why on the line", async () => {
    const s: Script = {
      calls: [],
      statuses: [],
      providers: { "local-llm": LOCAL },
      health: { "local-llm": { ok: true, modelCount: 7, testedAt: NOW } },
      completion: { "local-llm": { ok: false, outcome: "not-usable", provider: "local-llm", reason: "This endpoint needs custom headers the dashboard cannot send.", testedAt: NOW } },
    };
    const c = await mount(s);
    expect(pillOf(row(c, "local-llm"))).toBe("Connected · 7 models");
    expect(within(row(c, "local-llm")).getByTestId("provider-test-line-local-llm").textContent).toContain("needs custom headers");
  });

  it("every pill is announced: role=status", async () => {
    const c = await mount({ calls: [], statuses: [ANTHROPIC] });
    expect(row(c, "anthropic").querySelector('[data-testid="health-pill"]')?.getAttribute("role")).toBe("status");
  });
});

describe("Test", () => {
  it("subscription row: posts { source:auth, id }, shows Testing… (disabled) then the answer's pill and line", async () => {
    let release: (r: Response) => void = () => {};
    const s: Script = { calls: [], statuses: [ANTHROPIC], test: () => new Promise<Response>((resolve) => { release = resolve; }) };
    const c = await mount(s);
    const button = within(row(c, "anthropic")).getByRole("button", { name: "Test Anthropic (Claude Pro/Max)" }) as HTMLButtonElement;
    fireEvent.click(button);
    await waitFor(() => expect(pillOf(row(c, "anthropic"))).toBe("Testing…"));
    expect(testBody(s)).toEqual([{ source: "auth", id: "anthropic" }]);
    const busy = within(row(c, "anthropic")).getByTestId("provider-test-anthropic") as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(busy.textContent).toContain("Testing…");
    await act(async () => release(json(okAnswer({ provider: "anthropic", testedAt: Date.now() }))));
    await waitFor(() => expect(pillOf(row(c, "anthropic"))).toBe("Responds"));
    const line = within(row(c, "anthropic")).getByTestId("provider-test-line-anthropic").textContent;
    expect(line).toContain("claude-haiku-4-5");
    expect(line).toContain("820 ms");
    expect(line).toMatch(/just now|min ago/);
  });

  it("a manual test never announces a credential change", async () => {
    const onEvent = vi.fn();
    window.addEventListener(PROVIDER_AUTH_EVENT, onEvent);
    const c = await mount({ calls: [], statuses: [ANTHROPIC] });
    fireEvent.click(within(row(c, "anthropic")).getByTestId("provider-test-anthropic"));
    await waitFor(() => expect(pillOf(row(c, "anthropic"))).toBe("Responds"));
    expect(onEvent).not.toHaveBeenCalled();
    window.removeEventListener(PROVIDER_AUTH_EVENT, onEvent);
  });

  it("custom row: posts { source:custom, id } and keeps Refresh models, Test and Edit in that order", async () => {
    const s: Script = { calls: [], statuses: [], providers: { "local-llm": LOCAL } };
    const c = await mount(s);
    const names = Array.from(row(c, "local-llm").querySelectorAll("button")).map((b) => b.textContent?.trim() || b.getAttribute("aria-label"));
    expect(names.indexOf("Refresh models")).toBeLessThan(names.findIndex((n) => n?.startsWith("Test")));
    expect(names.findIndex((n) => n?.startsWith("Test"))).toBeLessThan(names.indexOf("Edit"));
    fireEvent.click(within(row(c, "local-llm")).getByTestId("provider-test-local-llm"));
    await waitFor(() => expect(testBody(s)).toEqual([{ source: "custom", id: "local-llm" }]));
  });

  it("Environment rows say the test ran from the dashboard server", async () => {
    const s: Script = { calls: [], statuses: [{ ...GOOGLE_ENV, completion: okAnswer({ model: "gemini-2.5-flash-lite", latencyMs: 540 }) }] };
    const c = await mount(s);
    expect(within(row(c, "google")).getByTestId("provider-test-line-google").textContent).toContain("tested from the dashboard server");
  });

  it("ambient Environment row: 'Not testable here' pill, no Test, still offers nothing to run", async () => {
    const c = await mount({ calls: [], statuses: [VERTEX_AMBIENT] });
    expect(pillOf(row(c, "google-vertex"))).toBe("Not testable here");
    expect(within(row(c, "google-vertex")).queryByTestId("provider-test-google-vertex")).toBeNull();
    expect(within(row(c, "google-vertex")).queryByRole("button", { name: /^Test / })).toBeNull();
  });

  it("not-testable result says why in words", async () => {
    const s: Script = { calls: [], statuses: [{ ...OPENAI, completion: { ok: false, outcome: "not-testable", provider: "amazon-bedrock", reason: "Amazon Bedrock cannot be tested from the dashboard.", testedAt: NOW } }] };
    const c = await mount(s);
    expect(pillOf(row(c, "openai-api"))).toBe("Not testable here");
    expect(row(c, "openai-api").textContent).toContain("Amazon Bedrock cannot be tested from the dashboard.");
  });

  it("rejected key: pill with status, inline error with Copy details; the line never shows the upstream text", async () => {
    const answer = { ok: false, outcome: "auth-rejected", provider: "openai", model: "gpt-5-nano", status: 401, error: "401 invalid_api_key: sk-secret", testedAt: Date.now() };
    const c = await mount({ calls: [], statuses: [OPENAI], test: () => json(answer) });
    fireEvent.click(within(row(c, "openai-api")).getByTestId("provider-test-openai-api"));
    await waitFor(() => expect(pillOf(row(c, "openai-api"))).toBe("Key rejected · 401"));
    const err = within(row(c, "openai-api")).getByTestId("provider-test-error-openai-api");
    expect(err.textContent).toMatch(/Sign in again or replace the key with Edit/);
    expect(err.textContent).not.toContain("sk-secret");
    expect(within(err).getByRole("button", { name: /copy details/i })).toBeTruthy();
  });

  it("a refused request (404) shows an inline error, not a pill change", async () => {
    const c = await mount({ calls: [], statuses: [ANTHROPIC], test: () => json({ error: "Provider is not connected" }, 404) });
    fireEvent.click(within(row(c, "anthropic")).getByTestId("provider-test-anthropic"));
    await waitFor(() => expect(within(row(c, "anthropic")).getByTestId("provider-test-error-anthropic").textContent).toContain("Provider is not connected"));
    expect(pillOf(row(c, "anthropic"))).toBe("Not tested");
  });

  it("a busy answer is told as such, not cached as a result", async () => {
    const c = await mount({ calls: [], statuses: [ANTHROPIC], test: () => json({ ok: false, outcome: "busy", provider: "anthropic", testedAt: Date.now() }) });
    fireEvent.click(within(row(c, "anthropic")).getByTestId("provider-test-anthropic"));
    await waitFor(() => expect(within(row(c, "anthropic")).getByTestId("provider-test-error-anthropic").textContent).toMatch(/try again/i));
    expect(pillOf(row(c, "anthropic"))).toBe("Not tested");
  });

  it("icon-only below sm: the label text is hidden by class, the accessible name stays 'Test <name>'", async () => {
    const c = await mount({ calls: [], statuses: [], providers: { fakellm: LOCAL } });
    const button = within(row(c, "fakellm")).getByRole("button", { name: "Test fakellm" });
    const label = Array.from(button.querySelectorAll("span")).find((n) => n.textContent === "Test");
    expect(label?.className).toContain("hidden");
    expect(label?.className).toContain("sm:inline");
  });
});

describe("Test with another model…", () => {
  const MODELS = { auto: { model: "llama3.2:3b", why: "first listed" }, models: ["qwen2.5-coder:7b", "llama3.2:3b", "mistral:7b"] };
  const open = async (c: { container: HTMLElement }) => {
    fireEvent.click(within(row(c, "local-llm")).getByTestId("settings-overflow-menu"));
    fireEvent.click(within(row(c, "local-llm")).getByRole("menuitem", { name: "Test with another model…" }));
    return await waitFor(() => within(row(c, "local-llm")).getByTestId("provider-test-picker-local-llm"));
  };

  it("opens inline (no dialog) with Automatic first, runs the chosen model and names it on the line", async () => {
    const s: Script = {
      calls: [],
      statuses: [],
      providers: { "local-llm": LOCAL },
      models: () => json(MODELS),
      test: (b) => json(okAnswer({ provider: "local-llm", model: b.model ?? "llama3.2:3b", testedAt: Date.now() })),
    };
    const c = await mount(s);
    const picker = await open(c);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(row(c, "local-llm").contains(picker)).toBe(true);
    expect(s.calls.some((x) => x.url.includes("/api/provider-auth/test-models?source=custom&id=local-llm"))).toBe(true);
    const select = await waitFor(() => {
      const el = within(picker).getByTestId("provider-test-model-local-llm") as HTMLSelectElement;
      expect(el.options.length).toBe(4);
      return el;
    });
    expect(select.options[0].textContent).toMatch(/^Automatic \(llama3\.2:3b · first listed\)/);
    fireEvent.change(select, { target: { value: "qwen2.5-coder:7b" } });
    fireEvent.click(within(picker).getByTestId("provider-run-test-local-llm"));
    await waitFor(() => expect(testBody(s)).toEqual([{ source: "custom", id: "local-llm", model: "qwen2.5-coder:7b" }]));
    await waitFor(() => expect(within(row(c, "local-llm")).getByTestId("provider-test-line-local-llm").textContent).toContain("qwen2.5-coder:7b"));
    expect(within(row(c, "local-llm")).queryByTestId("provider-test-picker-local-llm")).toBeNull();
  });

  it("Automatic runs the test without a model (the server picks)", async () => {
    const s: Script = { calls: [], statuses: [], providers: { "local-llm": LOCAL }, models: () => json(MODELS) };
    const c = await mount(s);
    const picker = await open(c);
    await waitFor(() => expect((within(picker).getByTestId("provider-test-model-local-llm") as HTMLSelectElement).options.length).toBe(4));
    fireEvent.click(within(picker).getByTestId("provider-run-test-local-llm"));
    await waitFor(() => expect(testBody(s)).toEqual([{ source: "custom", id: "local-llm" }]));
  });

  it("Cancel closes the picker and requests no test", async () => {
    const s: Script = { calls: [], statuses: [], providers: { "local-llm": LOCAL }, models: () => json(MODELS) };
    const c = await mount(s);
    const picker = await open(c);
    fireEvent.click(within(picker).getByRole("button", { name: "Cancel" }));
    expect(within(row(c, "local-llm")).queryByTestId("provider-test-picker-local-llm")).toBeNull();
    expect(testBody(s)).toEqual([]);
  });

  it("a row with nothing to pick says so and offers no Run test", async () => {
    const s: Script = { calls: [], statuses: [], providers: { "local-llm": LOCAL }, models: () => json({ auto: null, models: [] }) };
    const c = await mount(s);
    const picker = await open(c);
    await waitFor(() => expect(picker.textContent).toMatch(/No models/i));
    expect(within(picker).queryByTestId("provider-run-test-local-llm")).toBeNull();
  });

  it("is offered on testable rows only", async () => {
    const c = await mount({ calls: [], statuses: [ANTHROPIC, VERTEX_AMBIENT] });
    fireEvent.click(within(row(c, "anthropic")).getByTestId("settings-overflow-menu"));
    expect(within(row(c, "anthropic")).queryByRole("menuitem", { name: "Test with another model…" })).toBeTruthy();
    fireEvent.click(within(row(c, "google-vertex")).getByTestId("settings-overflow-menu"));
    expect(within(row(c, "google-vertex")).queryByRole("menuitem", { name: "Test with another model…" })).toBeNull();
  });
});

describe("following a running test (#F6 at the section)", () => {
  it("re-reads both sources about every 1.5 s without announcing a change, until neither reports testing", async () => {
    const onEvent = vi.fn();
    window.addEventListener(PROVIDER_AUTH_EVENT, onEvent);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const s: Script = { calls: [], statuses: [{ ...ANTHROPIC, testing: true }] };
    stub(s);
    const c = render(<ProviderAuthSection />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(c.container.querySelector('[data-row-id="anthropic"]')).toBeTruthy();
    expect(pillOf(row(c, "anthropic"))).toBe("Testing…");
    const reads = () => s.calls.filter((x) => x.url.includes("/api/provider-auth/status")).length;
    const before = reads();
    await act(async () => { await vi.advanceTimersByTimeAsync(3_100); });
    expect(reads()).toBe(before + 2);
    expect(s.calls.filter((x) => x.url.includes("/api/providers")).length).toBeGreaterThanOrEqual(3);
    // The server finishes the test.
    s.statuses = [{ ...ANTHROPIC, completion: okAnswer({ testedAt: Date.now() }) }];
    await act(async () => { await vi.advanceTimersByTimeAsync(1_600); });
    expect(pillOf(row(c, "anthropic"))).toBe("Responds");
    const settled = reads();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(reads()).toBe(settled);
    expect(onEvent).not.toHaveBeenCalled();
    window.removeEventListener(PROVIDER_AUTH_EVENT, onEvent);
  });

  it("follows a custom endpoint that GET /api/providers reports as testing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const s: Script = { calls: [], statuses: [], providers: { "local-llm": LOCAL }, testing: { "local-llm": true } };
    stub(s);
    const c = render(<ProviderAuthSection />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(pillOf(row(c, "local-llm"))).toBe("Testing…");
    s.testing = {};
    s.completion = { "local-llm": okAnswer({ provider: "local-llm", testedAt: Date.now() }) };
    await act(async () => { await vi.advanceTimersByTimeAsync(1_600); });
    expect(pillOf(row(c, "local-llm"))).toBe("Responds");
  });

  it("at the 50 s bound shows the last finished result (or 'Not tested'), never a lingering Testing…", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const s: Script = {
      calls: [],
      statuses: [{ ...ANTHROPIC, testing: true }, { ...OPENAI, testing: true, completion: okAnswer({ model: "gpt-5-nano", testedAt: Date.now() - 60_000 }) }],
    };
    stub(s);
    const c = render(<ProviderAuthSection />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { await vi.advanceTimersByTimeAsync(55_000); });
    expect(pillOf(row(c, "anthropic"))).toBe("Not tested");
    expect(pillOf(row(c, "openai-api"))).toBe("Responds");
    const settled = s.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(s.calls.length).toBe(settled);
  });
});
