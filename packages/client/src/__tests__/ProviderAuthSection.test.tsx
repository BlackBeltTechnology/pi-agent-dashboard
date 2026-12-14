/**
 * Component tests for the REDESIGNED ProviderAuthSection — the connected list.
 *
 * The section lists ONLY providers that hold a credential, merging two
 * independent sources keyed by (source, id):
 *   - `auth` rows from GET /api/provider-auth/status (configured ?? authenticated)
 *   - `custom` rows from GET /api/providers (client-side configured predicate)
 * Badges carry the credential KIND as a word (D1): only `ambient` or
 * `source === "environment"` earns Environment.
 *
 * Covers test-plan E7, E8, E9, P3, F9, F11 and the D6 dual-row precedence of
 * change redesign-providers-settings-page. See change:
 * redesign-providers-settings-page.
 */

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { customEndpointConfigured, ProviderAuthSection } from "../components/settings/ProviderAuthSection.js";
import { PROVIDER_AUTH_EVENT, useProvidersReady } from "../hooks/useProvidersReady.js";
import { firstRowAction, menuHas, rowAction } from "./provider-row-actions.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface FetchScript {
  statuses?: any[];
  providers?: Record<string, any>;
  health?: Record<string, any>;
  catalogueReady?: boolean;
  /** `fallback` field of the catalogue-ready body; undefined = field omitted (older server). */
  catalogueFallback?: boolean;
  /** GET /api/provider-auth/legacy-provider-ids payload; undefined = older server (404). */
  legacyProviderIds?: any[];
  statusMode?: "ok" | "500" | "nonarray" | "reject";
  providersMode?: "ok" | "500" | "reject";
  apiKeyPut?: () => Promise<any>;
  providerDelete?: () => Promise<any>;
  providerPatch?: () => Promise<any>;
  statusGets: number;
  providersGets: number;
}

function stubFetch(script: FetchScript) {
  return vi.fn(async (url: string, init?: any) => {
    if (url.includes("/api/provider-auth/status")) {
      script.statusGets++;
      if (script.statusMode === "500") {
        return { ok: false, status: 500, json: async () => ({ statusCode: 500, error: "Internal Server Error", message: "boom" }) } as any;
      }
      if (script.statusMode === "nonarray") {
        return { ok: true, status: 200, json: async () => ({ ids: [] }) } as any;
      }
      if (script.statusMode === "reject") throw new TypeError("simulated network failure");
      return { ok: true, status: 200, json: async () => script.statuses } as any;
    }
    if (url.includes("/api/providers")) {
      script.providersGets++;
      if (script.providersMode === "500") {
        return { ok: false, status: 500, json: async () => ({ statusCode: 500, error: "Internal Server Error" }) } as any;
      }
      if (script.providersMode === "reject") throw new TypeError("simulated network failure");
      if (init?.method === "PATCH") return script.providerPatch ? await script.providerPatch() : { ok: true, json: async () => ({ success: true }) } as any;
      return { ok: true, status: 200, json: async () => ({ success: true, providers: script.providers ?? {}, health: script.health ?? {} }) } as any;
    }
    if (url.includes("/api/provider-auth/legacy-provider-ids")) {
      if (script.legacyProviderIds === undefined) return { ok: false, status: 404, json: async () => ({ error: "Not Found" }) } as any;
      return { ok: true, status: 200, json: async () => ({ legacyProviderIds: script.legacyProviderIds }) } as any;
    }
    if (url.includes("/api/provider-auth/catalogue-ready")) {
      return { ok: true, status: 200, json: async () => ({ ready: script.catalogueReady ?? true, ...(script.catalogueFallback === undefined ? {} : { fallback: script.catalogueFallback }) }) } as any;
    }
    if (url.includes("/api/provider-auth/api-key")) return script.apiKeyPut ? await script.apiKeyPut() : { ok: true, json: async () => ({ ok: true }) } as any;
    if (/\/api\/provider-auth\/[^/]+$/.test(url) && init?.method === "DELETE") return script.providerDelete ? await script.providerDelete() : { ok: true, json: async () => ({ ok: true }) } as any;
    return { ok: true, status: 200, json: async () => ({}) } as any;
  });
}

/** Mount the section and wait for the two source fetches to settle. */
async function renderSection(script: FetchScript, onCredentialsChanged?: () => void) {
  const fetchMock = stubFetch(script);
  vi.stubGlobal("fetch", fetchMock);
  const c = render(<ProviderAuthSection onCredentialsChanged={onCredentialsChanged} />);
  await waitFor(() => {
    // Both sources have been read at least once.
    expect(script.statusGets).toBeGreaterThanOrEqual(1);
    expect(script.providersGets).toBeGreaterThanOrEqual(1);
  });
  return { c, fetchMock };
}

function rows(c: { container: HTMLElement }) {
  return Array.from(c.container.querySelectorAll('[data-testid="provider-row"]'));
}

function badgeOf(row: Element): string {
  return row.querySelector('[data-testid="provider-badge"]')?.textContent ?? "";
}

// ── E7 — badge mapping: only ambient/environment earn Environment ────────────

describe("badge mapping (E7, D1)", () => {
  it("maps each row kind to its badge word", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "p-oauth", name: "OAuth Prov", flowType: "auth_code", authenticated: true, expires: Date.now() + 86_400_000, configured: true, source: "stored" },
        { id: "p-key", name: "Key Prov", flowType: "api_key", authenticated: true, maskedKey: "sk-…abc", configured: true, source: "stored" },
        { id: "p-ambient", name: "Ambient Prov", flowType: "api_key", authenticated: true, ambient: true, configured: true },
        { id: "p-env", name: "Env Prov", flowType: "api_key", authenticated: true, configured: true, source: "environment", envVar: "ENV_PROV_KEY" },
        { id: "p-runtime", name: "Runtime Prov", flowType: "api_key", authenticated: true, configured: true, source: "runtime" },
        { id: "p-mjk", name: "MJK Prov", flowType: "api_key", authenticated: true, configured: true, source: "models_json_key" },
      ],
    };
    const { c } = await renderSection(script);

    const byId = (id: string) => rows(c).find((r) => r.getAttribute("data-row-id") === id);
    await waitFor(() => expect(rows(c)).toHaveLength(6));
    expect(badgeOf(byId("p-oauth")!)).toBe("Subscription");
    expect(badgeOf(byId("p-key")!)).toBe("API key");
    expect(badgeOf(byId("p-ambient")!)).toBe("Environment");
    expect(badgeOf(byId("p-env")!)).toBe("Environment");
    expect(badgeOf(byId("p-runtime")!)).toBe("API key");
    expect(badgeOf(byId("p-mjk")!)).toBe("API key");
  });

  it("an Environment row names its envVar and offers no Remove", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "p-env", name: "Env Prov", flowType: "api_key", authenticated: true, configured: true, source: "environment", envVar: "ENV_PROV_KEY" },
      ],
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    expect(rows(c)[0].textContent).toContain("ENV_PROV_KEY");
    expect(rows(c)[0].textContent).not.toMatch(/remove/i);
  });

  it("an ambient row without a known envVar names the ambient mechanism, never an empty variable", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "p-ambient", name: "Ambient Prov", flowType: "api_key", authenticated: true, ambient: true, configured: true },
      ],
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    const text = rows(c)[0].textContent ?? "";
    expect(badgeOf(rows(c)[0])).toBe("Environment");
    expect(text).toMatch(/application default credentials/i);
    expect(text).not.toContain("()");
  });

  it("a stored key takes precedence over ambient — the row renders as an API-key row", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "p-both", name: "Both Prov", flowType: "api_key", authenticated: true, ambient: true, maskedKey: "sk-…stored", configured: true },
      ],
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    expect(badgeOf(rows(c)[0])).toBe("API key");
    expect(rows(c)[0].textContent).toContain("sk-…stored");
  });
});

// ── E8 — the custom-endpoint configured predicate ────────────────────────────

describe("custom-endpoint configured predicate (E8)", () => {
  const ENTRIES = {
    "a-empty": { baseUrl: "http://x/v1", apiKey: "", api: "openai-completions" },
    "b-unset": { baseUrl: "http://x/v1", apiKey: "$UNSET", api: "openai-completions" },
    "c-set": { baseUrl: "http://x/v1", apiKey: "$SET", api: "openai-completions" },
    "d-literal": { baseUrl: "http://x/v1", apiKey: "***", api: "openai-completions" },
  };

  it("the pure predicate lists ✗ ✗ ✓ ✓ across the four key forms", () => {
    process.env.SET = "sk-x";
    try {
      expect(customEndpointConfigured(ENTRIES["a-empty"])).toBe(false);
      expect(customEndpointConfigured(ENTRIES["b-unset"])).toBe(false);
      expect(customEndpointConfigured(ENTRIES["c-set"])).toBe(true);
      expect(customEndpointConfigured(ENTRIES["d-literal"])).toBe(true);
    } finally {
      delete process.env.SET;
    }
  });

  it("the server's apiKeyResolved annotation is authoritative over the local oracle (E8)", () => {
    // No SET in this environment: the absent-annotation oracle would call the
    // reference unresolved — the server's annotation says resolved.
    expect(customEndpointConfigured({ baseUrl: "http://x/v1", apiKey: "$ANNOTATED", apiKeyResolved: true })).toBe(true);
    process.env.SET = "sk-x";
    try {
      // SET present in this environment: the oracle would say resolved — the
      // annotation says not.
      expect(customEndpointConfigured({ baseUrl: "http://x/v1", apiKey: "$SET", apiKeyResolved: false })).toBe(false);
    } finally {
      delete process.env.SET;
    }
  });

  it("renders only the resolvable entries, badged Custom endpoint — never Environment", async () => {
    vi.stubEnv?.("SET", "sk-x");
    process.env.SET = "sk-x";
    const script: FetchScript = { statusGets: 0, providersGets: 0, providers: ENTRIES };
    const { c } = await renderSection(script);

    await waitFor(() => expect(rows(c)).toHaveLength(2));
    for (const row of rows(c)) {
      expect(row.getAttribute("data-row-source")).toBe("custom");
      expect(badgeOf(row)).toBe("Custom endpoint");
      expect(badgeOf(row)).not.toBe("Environment");
    }
    expect(rows(c).map((r) => r.getAttribute("data-row-id")).sort()).toEqual(["c-set", "d-literal"]);
    delete process.env.SET;
  });

  it("a RESOLVED $NAME reference annotated by the server is listed even though no local oracle knows it (E8)", async () => {
    // PROBE_ONLY is deliberately absent from THIS environment: only the
    // server's apiKeyResolved annotation can vouch for the reference.
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      providers: { annotated: { baseUrl: "http://x/v1", apiKey: "$PROBE_ONLY", apiKeyResolved: true, api: "openai-completions" } },
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    expect(rows(c)[0].getAttribute("data-row-id")).toBe("annotated");
    expect(badgeOf(rows(c)[0])).toBe("Custom endpoint");
  });

  it("an UNRESOLVED annotated $NAME reference stays unlisted even when a local oracle would resolve it (E8)", async () => {
    process.env.SET = "sk-x";
    try {
      const script: FetchScript = {
        statusGets: 0,
        providersGets: 0,
        statuses: [],
        providers: { "unset-remote": { baseUrl: "http://x/v1", apiKey: "$SET", apiKeyResolved: false, api: "openai-completions" } },
      };
      const { c } = await renderSection(script);
      await waitFor(() => expect(script.providersGets).toBeGreaterThanOrEqual(1));
      expect(rows(c)).toHaveLength(0);
      // With nothing listed and the catalogue available, the empty state shows.
      await waitFor(() => expect(c.getByTestId("providers-empty")).toBeTruthy());
    } finally {
      delete process.env.SET;
    }
  });
});

// ── E9 — an old server without `configured` must not produce an empty list ──

describe("configured ?? authenticated fallback (E9)", () => {
  it("lists the authenticated rows when `configured` is absent on every row", async () => {
    const statuses = Array.from({ length: 41 }, (_, i) => ({
      id: `prov-${i}`,
      name: `Prov ${i}`,
      flowType: "api_key",
      authenticated: i < 2,
      ...(i < 2 ? { maskedKey: `sk-…${i}` } : {}),
    }));
    const script: FetchScript = { statusGets: 0, providersGets: 0, statuses };
    const { c } = await renderSection(script);

    await waitFor(() => expect(rows(c)).toHaveLength(2));
  });
});

// ── P3 — render cost: the unconfigured never mount a row ────────────────────

describe("configured-only list projection (P3)", () => {
  it("mounts exactly the 6 configured rows of a 41-row status response", async () => {
    const statuses = Array.from({ length: 41 }, (_, i) => ({
      id: `prov-${i}`,
      name: `Prov ${i}`,
      flowType: i % 7 === 0 ? "auth_code" : "api_key",
      authenticated: i < 6,
      configured: i < 6,
      ...(i < 6 ? { maskedKey: `sk-…${i}` } : {}),
    }));
    const script: FetchScript = { statusGets: 0, providersGets: 0, statuses };
    const { c } = await renderSection(script);

    await waitFor(() => expect(rows(c)).toHaveLength(6));
    // No row carries a key input or login button for the unconfigured 35 —
    // the list has no "Add Key" affordance at rest (key entry lives in the
    // Add-provider dialog).
    expect(c.container.querySelectorAll("input[type=password]")).toHaveLength(0);
  });

  it("an unconfigured provider renders no row at all", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: false, configured: false },
        { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, maskedKey: "sk-…9f2", configured: true, source: "stored" },
      ],
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    expect(rows(c)[0].getAttribute("data-row-id")).toBe("openai");
    expect(c.container.textContent).not.toContain("Anthropic");
  });
});

// ── D6 / F11 — row identity is (source, id); both rows render ───────────────

describe("dual-source row identity (D6, F11)", () => {
  it("renders an anthropic OAuth row AND an anthropic custom-endpoint row", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored" },
      ],
      providers: {
        anthropic: { baseUrl: "http://10.0.0.4:8000/v1", apiKey: "***", api: "openai-completions" },
      },
    };
    const { c } = await renderSection(script);

    await waitFor(() => expect(rows(c)).toHaveLength(2));
    const authRow = rows(c).find((r) => r.getAttribute("data-row-source") === "auth");
    const customRow = rows(c).find((r) => r.getAttribute("data-row-source") === "custom");
    expect(authRow!.getAttribute("data-row-id")).toBe("anthropic");
    expect(badgeOf(authRow!)).toBe("Subscription");
    expect(customRow!.getAttribute("data-row-id")).toBe("anthropic");
    expect(badgeOf(customRow!)).toBe("Custom endpoint");
    // Every connected row carries a health pill (add-provider-completion-test reverses D8's custom-only scope).
    expect(authRow!.querySelector('[data-testid="health-pill"]')).toBeTruthy();
    expect(customRow!.querySelector('[data-testid="health-pill"]')).toBeTruthy();
  });
});

// ── F7 — catalogue unavailable ≠ nothing configured (D5) ──────────────────

describe("catalogue unavailable (F7, D5)", () => {
  it("renders the scoped notice, keeps the Add control, and suppresses the empty state", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored" },
      ],
      catalogueReady: false,
    };
    const { c } = await renderSection(script);

    // The subscription row still renders — the notice never replaces the list.
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    expect(c.getByTestId("catalogue-unavailable-notice")).toBeTruthy();
    // The Add control remains — it is the only path to adding a credential.
    expect(c.getByTestId("add-provider-button")).toBeTruthy();
    // The "nothing configured" empty state is suppressed.
    expect(c.queryByTestId("providers-empty")).toBeNull();
  });

  it("suppresses the empty state with no rows at all while the catalogue is unavailable", async () => {
    const script: FetchScript = { statusGets: 0, providersGets: 0, statuses: [], catalogueReady: false };
    const { c } = await renderSection(script);

    await waitFor(() => expect(c.getByTestId("catalogue-unavailable-notice")).toBeTruthy());
    expect(c.queryByTestId("providers-empty")).toBeNull();
    expect(c.getByTestId("add-provider-button")).toBeTruthy();
  });

  it("renders the empty state only when the catalogue is available", async () => {
    const script: FetchScript = { statusGets: 0, providersGets: 0, statuses: [], catalogueReady: true };
    const { c } = await renderSection(script);

    await waitFor(() => expect(c.getByTestId("providers-empty")).toBeTruthy());
    expect(c.queryByTestId("catalogue-unavailable-notice")).toBeNull();
    expect(c.getByTestId("add-provider-button")).toBeTruthy();
  });
});

// ── fix-provider-catalogue-first-run (test-plan #F1–#F3) ───────────────────

describe("catalogue fallback (first run)", () => {
  it("F1: fallback → info notice + normal empty state; picker lists the fallback providers", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: false, configured: false },
        { id: "deepseek", name: "DeepSeek", flowType: "api_key", authenticated: false, configured: false },
      ],
      catalogueReady: false,
      catalogueFallback: true,
    };
    const { c } = await renderSection(script);

    await waitFor(() => expect(c.getByTestId("catalogue-fallback-notice")).toBeTruthy());
    expect(c.getByTestId("providers-empty")).toBeTruthy();
    expect(c.queryByTestId("catalogue-unavailable-notice")).toBeNull();

    fireEvent.click(c.getByTestId("add-provider-button"));
    expect(await c.findByText(/deepseek/i)).toBeTruthy();
    expect(c.getByText(/custom endpoint/i)).toBeTruthy();
  });

  it("F2: unavailable (no fallback) keeps the warning, suppresses the empty state, keeps Add", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [],
      catalogueReady: false,
      catalogueFallback: false,
    };
    const { c } = await renderSection(script);

    await waitFor(() => expect(c.getByTestId("catalogue-unavailable-notice")).toBeTruthy());
    expect(c.queryByTestId("providers-empty")).toBeNull();
    expect(c.queryByTestId("catalogue-fallback-notice")).toBeNull();
    expect(c.getByTestId("add-provider-button")).toBeTruthy();
  });

  it("F3: an older server without the fallback field is treated as unavailable", async () => {
    const script: FetchScript = { statusGets: 0, providersGets: 0, statuses: [], catalogueReady: false };
    const { c } = await renderSection(script);

    await waitFor(() => expect(c.getByTestId("catalogue-unavailable-notice")).toBeTruthy());
    expect(c.queryByTestId("catalogue-fallback-notice")).toBeNull();
  });
});

// ── E17/F10 — health pills scoped to custom endpoints; pending reconcile ──

describe("health pill scope and pending reconcile (E17, F10)", () => {
  it("renders a pill on every connected row (credential kinds included)", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored" },
        { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, maskedKey: "sk-…9f2", configured: true, source: "stored" },
        { id: "vertex", name: "Vertex", flowType: "api_key", authenticated: true, ambient: true, configured: true },
      ],
      providers: { "local-vllm": { baseUrl: "http://x/v1", apiKey: "***", api: "openai-completions" } },
      health: {},
    };
    const { c } = await renderSection(script);

    await waitFor(() => expect(rows(c)).toHaveLength(4));
    const pills = c.container.querySelectorAll('[data-testid="health-pill"]');
    expect(pills).toHaveLength(4);
    const stateOf = (id: string) => c.container.querySelector(`[data-row-id="${id}"] [data-testid="health-pill"]`)!.getAttribute("data-state");
    // Nothing tested yet → the neutral register; an ambient row cannot be tested from the dashboard.
    expect(stateOf("local-vllm")).toBe("not-tested");
    expect(stateOf("anthropic")).toBe("not-tested");
    expect(stateOf("openai")).toBe("not-tested");
    expect(stateOf("vertex")).toBe("not-testable");
  });

  it("a custom-endpoint write shows a pending pill, then reconciles from exactly one health read ~2 s later (F10)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      providers: {},
      providerPatch: () => {
        // The server persists the entry; subsequent GETs return it.
        script.providers = { "local-vllm": { baseUrl: "http://localhost:8000/v1", apiKey: "sk-x", api: "openai-completions" } };
        return Promise.resolve({ ok: true, json: async () => ({ success: true }) } as any);
      },
    };
    const fetchMock = stubFetch(script);
    vi.stubGlobal("fetch", fetchMock);
    const { fireEvent } = await import("@testing-library/react");
    const c = render(<ProviderAuthSection />);

    fireEvent.click(await c.findByTestId("add-provider-button"));
    fireEvent.click(await c.findByText(/custom endpoint/i));
    fireEvent.change(c.getByLabelText(/name/i), { target: { value: "local-vllm" } });
    fireEvent.change(c.getByLabelText(/base url/i), { target: { value: "http://localhost:8000/v1" } });
    fireEvent.change(c.getByLabelText(/api key/i), { target: { value: "sk-x" } });
    fireEvent.click(c.getByTestId("dialog-submit"));

    // The row appears immediately (optimistic) with the pending pill.
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    expect(c.container.querySelector('[data-testid="health-pill"]')!.getAttribute("data-state")).toBe("pending");
    // Let the write-path refresh settle before measuring the reconcile window.
    await waitFor(() => expect(script.providersGets).toBeGreaterThanOrEqual(2));
    const readsBefore = script.providersGets;

    // Exactly one more read, ~2 s after the write response.
    await vi.advanceTimersByTimeAsync(2100);
    await waitFor(() => expect(script.providersGets).toBe(readsBefore + 1));
    // Advance well past the reconcile window: no further reads may fire.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(script.providersGets).toBe(readsBefore + 1);
    vi.useRealTimers();
  });
});

// ── Probe (POST /api/providers/test) + live pill on the custom-endpoint row ──
// Moved from the deleted LlmProviderCard suites (change:
// redesign-providers-settings-page): the Test control lives in the provider
// dialog's main pane for SAVED providers (Edit on the row opens it, change
// add-provider-advanced-settings) — the payload carries the provider's name
// and the masked `***` key.

describe("custom-endpoint row Test action (moved from LlmProviderCard)", () => {
  const ENTRY = { baseUrl: "http://10.0.0.4:8000/v1", apiKey: "***", api: "openai-completions" };

  function scriptWithRow(health?: Record<string, any>): FetchScript {
    return { statusGets: 0, providersGets: 0, providers: { "local-vllm": { ...ENTRY } }, health };
  }

  /** Mount a section with the row, intercepting the probe POST separately. */
  async function renderRowWithProbe(script: FetchScript, probe: { calls: any[]; respond?: () => any }) {
    const base = stubFetch(script);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
      if (url.includes("/api/providers/test")) {
        probe.calls.push({ url, init });
        const body = probe.respond ? probe.respond() : { ok: true, status: 200, modelCount: 3, sample: ["m1"] };
        // fetchJsonResponse guards on the content-type header.
        return { ok: true, status: 200, headers: { get: () => "application/json" }, json: async () => body } as any;
      }
      return base(url, init);
    }));
    const c = render(<ProviderAuthSection />);
    await waitFor(() => expect(c.container.querySelector('[data-testid="provider-row"][data-row-id="local-vllm"]')).toBeTruthy());
    fireEvent.click(c.getByText("Edit"));
    const edit = () => within(screen.getByRole("dialog"));
    const testButton = () => edit().getByRole("button", { name: "Test" }) as HTMLButtonElement;
    /** The live Test pill sits in the dialog; the row keeps showing cached health. */
    const dialogPill = () => screen.getByRole("dialog").querySelector('[data-testid="health-pill"]')!;
    return { c, edit, testButton, dialogPill };
  }

  it("renders a Test control in the edit surface", async () => {
    const { testButton } = await renderRowWithProbe(scriptWithRow(), { calls: [] });
    expect(testButton()).toBeTruthy();
  });

  it("Test is disabled when the base URL is emptied and enabled again with a value", async () => {
    const { edit, testButton } = await renderRowWithProbe(scriptWithRow(), { calls: [] });
    expect(testButton().disabled).toBe(false);
    fireEvent.change(edit().getByLabelText(/base url/i), { target: { value: "" } });
    expect(testButton().disabled).toBe(true);
    fireEvent.change(edit().getByLabelText(/base url/i), { target: { value: "http://10.0.0.9:8000/v1" } });
    expect(testButton().disabled).toBe(false);
  });

  it("Test is disabled when the API key is emptied", async () => {
    const { edit, testButton } = await renderRowWithProbe(scriptWithRow(), { calls: [] });
    fireEvent.change(edit().getByLabelText(/api key/i), { target: { value: "" } });
    expect(testButton().disabled).toBe(true);
  });

  it("clicking Test POSTs the probe with the SAVED provider's name and masked key, then updates the pill live", async () => {
    const probe = { calls: [] as any[] };
    const { c, testButton, dialogPill } = await renderRowWithProbe(scriptWithRow(), probe);
    fireEvent.click(testButton());
    await waitFor(() => expect(probe.calls).toHaveLength(1));
    const { url, init } = probe.calls[0];
    expect(url).toContain("/api/providers/test");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ name: "local-vllm", baseUrl: "http://10.0.0.4:8000/v1", apiKey: "***", api: "openai-completions" });
    // The ok probe result updates the dialog's pill live: green, model count, no error line.
    await waitFor(() => expect(dialogPill().getAttribute("data-state")).toBe("ok"));
    expect(dialogPill().textContent).toMatch(/3 models/);
    expect(document.querySelector('[data-testid="provider-error-line"]')).toBeNull();
  });

  it("a failed Test updates the pill + error line live OVER the cached health", async () => {
    const probe = { calls: [] as any[], respond: () => ({ ok: false, status: 403, error: "forbidden now" }) };
    const { c, testButton, dialogPill } = await renderRowWithProbe(
      scriptWithRow({ "local-vllm": { ok: true, status: 200, modelCount: 5, testedAt: 1 } }),
      probe,
    );
    // The row starts connected from the cached health; the dialog's pill has no result yet.
    expect(c.container.querySelector('[data-testid="health-pill"]')!.getAttribute("data-state")).toBe("ok");
    expect(dialogPill().getAttribute("data-state")).toBe("not-tested");
    fireEvent.click(testButton());
    await waitFor(() => expect(dialogPill().getAttribute("data-state")).toBe("error"));
    expect(dialogPill().textContent).toMatch(/403/);
    // align-ui-contract-recipes: the raw error is behind "Copy details", not in the visible line.
    const line = document.querySelector('[data-testid="provider-error-line"]') as HTMLElement;
    expect(line.getAttribute("role")).toBe("alert");
    expect(line.textContent).not.toContain("forbidden now");
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(line.querySelector('[data-testid="provider-error-line-copy-details"]')!);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("forbidden now"));
  });

  it("discarding the edit drops the failed-Test result — only the row's cached health remains", async () => {
    const probe = { calls: [] as any[], respond: () => ({ ok: false, status: 401, error: "bad key" }) };
    const { c, testButton, dialogPill } = await renderRowWithProbe(
      scriptWithRow({ "local-vllm": { ok: true, modelCount: 5, testedAt: 1 } }),
      probe,
    );
    fireEvent.click(testButton());
    await waitFor(() => expect(dialogPill().getAttribute("data-state")).toBe("error"));
    // Discard (Cancel) → the dialog and its live result are gone; cached health shows.
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const pill = c.container.querySelector('[data-testid="health-pill"]')!;
    expect(pill.getAttribute("data-state")).toBe("ok");
    expect(pill.textContent).toMatch(/5 models/);
    expect(document.querySelector('[data-testid="provider-error-line"]')).toBeNull();
  });

  it("does not call the probe when the Test control is disabled", async () => {
    const probe = { calls: [] as any[] };
    const { edit, testButton } = await renderRowWithProbe(scriptWithRow(), probe);
    fireEvent.change(edit().getByLabelText(/base url/i), { target: { value: "" } });
    fireEvent.click(testButton());
    // Flush microtasks so a (buggy) async call path would have surfaced.
    await act(async () => {});
    expect(probe.calls).toHaveLength(0);
  });
});

// ── F9 — the single dispatch funnel ───────────────────────────────────────────
// Every successful write — from whichever control — dispatches exactly ONE
// provider-auth-event, through the section's single handleChanged funnel.
// A mount dispatches nothing; a failed write dispatches nothing.

/** Hook probe rendering the readiness state for in-DOM assertions. */
function ReadyProbe() {
  const state = useProvidersReady();
  return <div data-testid="providers-ready">{JSON.stringify(state)}</div>;
}

function trackEvents() {
  const events: CustomEvent[] = [];
  const onEvent = (e: Event) => events.push(e as CustomEvent);
  window.addEventListener(PROVIDER_AUTH_EVENT, onEvent);
  return { events, stop: () => window.removeEventListener(PROVIDER_AUTH_EVENT, onEvent) };
}

describe("single dispatch funnel (F9, restated for the dialog-era structure)", () => {
  beforeEach(() => {
    process.env.SET = undefined;
  });

  it("dispatches exactly one event when an api-key write succeeds from the dialog", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "deepseek", name: "DeepSeek", flowType: "api_key", authenticated: false, configured: false }],
    };
    const { events, stop } = trackEvents();
    const fetchMock = stubFetch(script);
    vi.stubGlobal("fetch", fetchMock);
    const { fireEvent } = await import("@testing-library/react");
    const c = render(<ProviderAuthSection />);

    // Open the Add dialog, pick the provider, submit a key.
    fireEvent.click(await c.findByTestId("add-provider-button"));
    const option = await c.findByText("DeepSeek");
    fireEvent.click(option);
    fireEvent.change(await c.findByLabelText(/api key/i), { target: { value: "sk-test-123" } });
    fireEvent.click(c.getByTestId("dialog-submit"));

    await waitFor(() => expect(events).toHaveLength(1));
    stop();
  });

  it("dispatches exactly one event on an OAuth sign-out from the row", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored" }],
    };
    const { events, stop } = trackEvents();
    const { fireEvent } = await import("@testing-library/react");
    const { c } = await renderSection(script);
    const { fireEvent: fe } = await import("@testing-library/react");
    void fe;
    await firstRowAction(c.container, "Sign Out");
    await waitFor(() => expect(events).toHaveLength(1));
    stop();
  });

  it("dispatches exactly one event on a custom-endpoint write and never opens the Save Bar path", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      providerPatch: () => Promise.resolve({ ok: true, json: async () => ({ success: true }) } as any),
    };
    const { events, stop } = trackEvents();
    const { fireEvent } = await import("@testing-library/react");
    const fetchMock = stubFetch(script);
    vi.stubGlobal("fetch", fetchMock);
    const c = render(<ProviderAuthSection />);

    fireEvent.click(await c.findByTestId("add-provider-button"));
    fireEvent.click(await c.findByText(/custom endpoint/i));
    fireEvent.change(c.getByLabelText(/name/i), { target: { value: "local-vllm" } });
    fireEvent.change(c.getByLabelText(/base url/i), { target: { value: "http://localhost:8000/v1" } });
    fireEvent.change(c.getByLabelText(/api key/i), { target: { value: "sk-x" } });
    fireEvent.click(c.getByTestId("dialog-submit"));

    await waitFor(() => expect(events).toHaveLength(1));
    stop();
  });

  it("dispatches nothing when the section merely mounts", async () => {
    const script: FetchScript = { statusGets: 0, providersGets: 0, statuses: [] };
    const { events, stop } = trackEvents();
    await renderSection(script);
    expect(events).toHaveLength(0);
    stop();
  });

  it("dispatches nothing on a failed write and keeps the error message", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "deepseek", name: "DeepSeek", flowType: "api_key", authenticated: false, configured: false }],
      apiKeyPut: () => Promise.resolve({ ok: false, json: async () => ({ error: "save failed" }) } as any),
    };
    const { events, stop } = trackEvents();
    const { fireEvent } = await import("@testing-library/react");
    const fetchMock = stubFetch(script);
    vi.stubGlobal("fetch", fetchMock);
    const c = render(<ProviderAuthSection />);

    fireEvent.click(await c.findByTestId("add-provider-button"));
    fireEvent.click(await c.findByText("DeepSeek"));
    fireEvent.change(await c.findByLabelText(/api key/i), { target: { value: "sk-test-123" } });
    fireEvent.click(c.getByTestId("dialog-submit"));

    await waitFor(() => expect(c.getByText("save failed")).toBeTruthy());
    expect(events).toHaveLength(0);
    stop();
  });

  it("keeps the owner callback wired to the funnel (refetchCatalogue contract)", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored" }],
    };
    const { events, stop } = trackEvents();
    const onCredentialsChanged = vi.fn();
    const { fireEvent } = await import("@testing-library/react");
    const { c } = await renderSection(script, onCredentialsChanged);
    await firstRowAction(c.container, "Sign Out");
    await waitFor(() => expect(onCredentialsChanged).toHaveBeenCalledTimes(1));
    expect(events).toHaveLength(1);
    stop();
  });

  it("an api-key removal dispatches and readiness drops (E1 of dispatch-provider-auth-event)", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, maskedKey: "sk-…abc", configured: true, source: "stored" }],
      providerDelete: () => {
        script.statuses = [];
        return Promise.resolve({ ok: true, json: async () => ({ ok: true }) } as any);
      },
    };
    const { events, stop } = trackEvents();
    const { fireEvent } = await import("@testing-library/react");
    const fetchMock = stubFetch(script);
    vi.stubGlobal("fetch", fetchMock);
    const c = render(<><ProviderAuthSection /><ReadyProbe /></>);
    const probe = () => JSON.parse(c.getByTestId("providers-ready").textContent!);
    await waitFor(() => expect(probe().ready).toBe(true));
    await firstRowAction(c.container, "Remove");
    await waitFor(() => expect(probe().ready).toBe(false));
    expect(events).toHaveLength(1);
    stop();
  });
});

// ── E30 — permanent-key credentials show no expiry ───────────────────────────

describe("permanent-key expiry (E30)", () => {
  it("an authenticated openrouter row with expires:null renders connected with no expiry text and no expired badge", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "openrouter", name: "OpenRouter", flowType: "auth_code", authenticated: true, configured: true, source: "stored", expires: null }],
    };
    const { c } = await renderSection(script);
    const row = c.container.querySelector('[data-testid="provider-row"][data-row-id="openrouter"]');
    expect(row).toBeTruthy();
    expect(row!.textContent).toContain("Subscription");
    // A null expiry is a PERMANENT credential: no countdown and no "expired"
    // state — the explicit null guard never invokes relativeExpiry.
    expect(row!.textContent).not.toMatch(/expired/i);
    expect(row!.textContent).not.toMatch(/expires in/);
  });
});

// ── pi 1.0.0: federation mechanism + Subscription vs Account ─────────────────
// See change: update-pi-core-1-0-adopt-apis (test-plan #F2, #F3).

describe("pi 1.0.0 provider rows (F2, F3)", () => {
  it("F2: a federation Environment row names its authLabel, not the generic ADC text", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        {
          id: "anthropic-api",
          name: "Anthropic (API Key)",
          flowType: "api_key",
          authenticated: true,
          configured: true,
          source: "environment",
          authLabel: "workload identity federation",
        },
      ],
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    const row = rows(c)[0];
    expect(badgeOf(row)).toBe("Environment");
    expect(row.textContent).toContain("workload identity federation");
    expect(row.textContent).not.toContain("application default credentials");
  });

  it("F3: subscription true / false / absent → Subscription / Account / Subscription; Sign out on all", async () => {
    const base = { flowType: "auth_code", authenticated: true, expires: Date.now() + 86_400_000, configured: true, source: "stored" };
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { ...base, id: "anthropic", name: "Anthropic", subscription: true },
        { ...base, id: "openrouter", name: "OpenRouter", subscription: false, expires: null },
        { ...base, id: "legacy", name: "Legacy" },
      ],
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(3));
    const byId = (id: string) => rows(c).find((r) => r.getAttribute("data-row-id") === id)!;
    expect(badgeOf(byId("anthropic"))).toBe("Subscription");
    expect(badgeOf(byId("openrouter"))).toBe("Account");
    expect(badgeOf(byId("legacy"))).toBe("Subscription");
    for (const id of ["anthropic", "openrouter", "legacy"]) {
      expect(menuHas(byId(id) as HTMLElement, "Sign Out"), id).toBe(true);
    }
  });
  it("F5 (radius): a configured Radius row shows the Account badge with Sign out", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "radius", name: "Radius", flowType: "auth_code", authenticated: true, expires: Date.now() + 86_400_000, configured: true, source: "stored", subscription: false },
      ],
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(1));
    expect(badgeOf(rows(c)[0])).toBe("Account");
    expect(menuHas(rows(c)[0] as HTMLElement, "Sign Out")).toBe(true);
  });
});

// ── F1/F2 — pi 1.0.3 renamed `azure-openai-responses` → `azure` ──────────────
// See change: update-pi-core-1-1-adopt-apis (test-plan #F1, #F2).
describe("legacy Azure provider-id rename notice (F1, F2)", () => {
  const OLD_ENTRY = {
    legacyId: "azure-openai-responses",
    newId: "azure",
    locations: ["auth.json", "settings.json:defaultProvider"],
  };
  const keyRow = { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, maskedKey: "sk-…abc", configured: true, source: "stored" };

  it("F1 shows a labelled warning with locations, consequence and fix; gone after an empty refresh", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [keyRow],
      legacyProviderIds: [OLD_ENTRY],
      providerDelete: () => {
        script.statuses = [];
        script.legacyProviderIds = [];
        return Promise.resolve({ ok: true, json: async () => ({ ok: true }) } as any);
      },
    };
    const { c } = await renderSection(script);

    const notice = await c.findByTestId("legacy-provider-rename-notice");
    const text = notice.textContent ?? "";
    expect(text).toMatch(/warning/i); // a text label, not colour alone
    expect(text).toContain("azure-openai-responses");
    expect(text).toContain("auth.json");
    expect(text).toContain("settings.json:defaultProvider");
    expect(text).toMatch(/fall back to another model/i);
    expect(text).toMatch(/prompt cache/i);
    expect(text).toContain("azure");
    expect(text).toContain("/login");

    await firstRowAction(c.container, "Remove");
    await waitFor(() => expect(c.queryByTestId("legacy-provider-rename-notice")).toBeNull());
  });

  it("F2 shows no notice when the list is empty or the server predates the route", async () => {
    for (const legacyProviderIds of [[], undefined]) {
      const script: FetchScript = { statusGets: 0, providersGets: 0, statuses: [keyRow], legacyProviderIds };
      const { c } = await renderSection(script);
      await waitFor(() => expect(rows(c)).toHaveLength(1));
      expect(c.queryByTestId("legacy-provider-rename-notice")).toBeNull();
      cleanup();
    }
  });
});

// ── add-provider-env-config — row summary, Edit pane, refusals ──────────────
// See change: add-provider-env-config (test-plan E28, E29, E33, F3, X11).

describe("provider settings on rows (add-provider-env-config)", () => {
  const vertexKey = { id: "google-vertex", name: "Google Vertex AI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "AI…xyz", method: "api-key", env: [] };
  const bedrock = {
    id: "amazon-bedrock", name: "Amazon Bedrock", flowType: "api_key", authenticated: true, configured: true, source: "stored",
    maskedKey: "bk-…abc", method: "bearer-token",
    env: [{ name: "AWS_SECRET_ACCESS_KEY", secret: true }, { name: "AWS_REGION", value: "us-east-1" }, { name: "MY_TOKEN", secret: true }],
  };

  /** Mount with extra routes for detect / key-file / PUT capture. */
  async function renderRows(statuses: any[], opts: { puts?: any[]; putAnswer?: () => any; detect?: any; holdStatus?: () => boolean } = {}) {
    const script: FetchScript = { statusGets: 0, providersGets: 0, statuses };
    const base = stubFetch(script);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
      if (opts.holdStatus?.() && url.includes("/api/provider-auth/status")) return new Promise(() => {});
      if (url.includes("/api/provider-auth/detect")) return { ok: true, status: 200, json: async () => opts.detect ?? {} } as any;
      if (url.includes("/api/provider-auth/key-file")) {
        return { ok: true, status: 200, json: async () => ({ ok: true, project: "rackinspect-prod", account: "sa@x.iam" }) } as any;
      }
      if (url.includes("/api/provider-auth/api-key") && init?.method === "PUT") {
        opts.puts?.push(JSON.parse(init.body));
        return opts.putAnswer ? opts.putAnswer() : ({ ok: true, json: async () => ({ ok: true }) } as any);
      }
      return base(url, init);
    }));
    const c = render(<ProviderAuthSection />);
    await waitFor(() => expect(rows(c).length).toBeGreaterThan(0));
    return { c, script };
  }

  const save = () => screen.getByRole("button", { name: /^save$/i }) as HTMLButtonElement;
  const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });

  it("F3: a row pi cannot use shows one warning line naming what is missing; ready and passed rows show none", async () => {
    const { c } = await renderRows([
      { ...vertexKey, id: "google-vertex", name: "A", method: "service-account", piReady: false, missing: ["GOOGLE_CLOUD_LOCATION"], maskedKey: undefined },
      { ...vertexKey, id: "p-b", name: "B", keyCheck: { state: "failed", status: 401, message: "API keys are not supported by this API" } },
      { ...vertexKey, id: "p-c", name: "C", piReady: true, keyCheck: { state: "ok" } },
      { ...vertexKey, id: "p-d", name: "D", piReady: false },
    ]);
    await waitFor(() => expect(rows(c)).toHaveLength(4));
    const warn = (id: string) => c.container.querySelector(`[data-row-id="${id}"] [data-testid="provider-env-not-ready"]`)?.textContent ?? null;
    expect(warn("google-vertex")).toMatch(/missing: Region/);
    expect(warn("p-b")).toMatch(/API keys are not supported by this API/);
    expect(warn("p-c")).toBeNull();
    expect(warn("p-d")).toMatch(/cannot use this setup/);
  });

  it("the row summary shows the method and non-secret values, never a variable name or a secret", async () => {
    const { c } = await renderRows([{
      id: "google-vertex", name: "Google Vertex AI", flowType: "api_key", authenticated: true, configured: true, source: "stored", method: "service-account", piReady: true,
      env: [
        { name: "GOOGLE_APPLICATION_CREDENTIALS", value: "/run/secrets/vertex-sa.json" },
        { name: "GOOGLE_CLOUD_PROJECT", value: "rackinspect-prod" },
        { name: "GOOGLE_CLOUD_LOCATION", value: "global" },
        { name: "MY_TOKEN", secret: true },
      ],
    }]);
    const text = c.container.querySelector('[data-testid="provider-env-summary"]')!.textContent!;
    expect(text).toContain("Key file");
    expect(text).toContain("vertex-sa.json");
    expect(text).not.toContain("/run/secrets");
    expect(text).toContain("rackinspect-prod");
    expect(text).toContain("global");
    expect(text).not.toMatch(/GOOGLE_|MY_TOKEN/);
  });

  it("an Edit of a key-only row sends only the key — no env", async () => {
    const puts: any[] = [];
    await renderRows([{ id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-…9f2" }], { puts });
    fireEvent.click(screen.getByText("Edit"));
    expect(save().disabled).toBe(true);
    type("env-api-key", "sk-new");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ provider: "openai", key: "sk-new" });
  });

  it("E28: switching a stored key to the key file removes the key and sets the file variables", async () => {
    const puts: any[] = [];
    await renderRows([vertexKey], { puts, detect: { suggested: "service-account" } });
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.change(await screen.findByTestId("env-method"), { target: { value: "service-account" } });
    type("env-field-GOOGLE_APPLICATION_CREDENTIALS", "/run/secrets/vertex-sa.json");
    await screen.findByTestId("env-keyfile-ok");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({
      provider: "google-vertex",
      key: null,
      env: { set: { GOOGLE_APPLICATION_CREDENTIALS: "/run/secrets/vertex-sa.json", GOOGLE_CLOUD_PROJECT: "rackinspect-prod", GOOGLE_CLOUD_LOCATION: "global" } },
    });
  });

  it("E29/E33: a Bedrock Edit changing only the region sends only the region — secrets stay put", async () => {
    const puts: any[] = [];
    await renderRows([bedrock], { puts });
    fireEvent.click(screen.getByText("Edit"));
    // The variables live in the dialog's Advanced → Variables pane (merge-provider-env-into-advanced).
    fireEvent.click(await screen.findByTestId("open-variables"));
    expect(screen.getByTestId("pane-variables").hidden).toBe(false);
    expect((within(screen.getByTestId("pane-variables")).getByTestId("env-advanced-input") as HTMLTextAreaElement).value).toMatch(/AWS_SECRET_ACCESS_KEY=•+\nMY_TOKEN=•+/);
    fireEvent.click(screen.getByTestId("pane-back"));
    type("env-field-AWS_REGION", "eu-west-1");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ provider: "amazon-bedrock", env: { set: { AWS_REGION: "eu-west-1" } } });
  });

  it("the PUT response row replaces the local row before the refresh lands", async () => {
    const answer = { ...bedrock, env: [{ name: "AWS_REGION", value: "eu-west-1" }], piReady: true };
    let held = false;
    const { c } = await renderRows([bedrock], {
      putAnswer: () => { held = true; return { ok: true, json: async () => ({ ok: true, row: answer }) } as any; },
      holdStatus: () => held,
    });
    fireEvent.click(screen.getByText("Edit"));
    await screen.findByTestId("open-variables");
    type("env-field-AWS_REGION", "eu-west-1");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(c.container.querySelector('[data-testid="provider-env-summary"]')?.textContent).toContain("eu-west-1"));
  });

  it("X11: a refused variable name renders the translated message next to the variable and is not reported as saved", async () => {
    const answer = () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: "reserved", code: "provider_auth.env_name_reserved", vars: { name: "NODE_OPTIONS" } }),
    }) as any;
    const puts: any[] = [];
    const { c } = await renderRows([bedrock], { puts, putAnswer: answer });
    fireEvent.click(screen.getByText("Edit"));
    // #X2: Advanced → Variables → type → Back → Save; the refusal navigates back to the Variables pane.
    fireEvent.click(await screen.findByTestId("open-variables"));
    fireEvent.change(screen.getByTestId("env-advanced-input"), { target: { value: "NODE_OPTIONS=--inspect" } });
    fireEvent.click(screen.getByTestId("pane-back"));
    expect(screen.getByTestId("pane-variables").hidden).toBe(true);
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].env.set).toEqual({ NODE_OPTIONS: "--inspect" });
    const err = await screen.findByTestId("env-advanced-error");
    expect(err.textContent).toBe("NODE_OPTIONS is reserved and cannot be set here.");
    await waitFor(() => expect(screen.getByTestId("pane-variables").hidden).toBe(false));
    expect(screen.getByTestId("open-variables-meta").textContent).toBe("check");
    // Still editing: the dialog did not close as saved.
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByTestId("provider-edit")).toBeTruthy();

    // #X3: the same refusal on a re-save with no edits navigates again.
    fireEvent.click(screen.getByTestId("pane-back"));
    expect(screen.getByTestId("pane-variables").hidden).toBe(true);
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(puts).toHaveLength(2));
    await waitFor(() => expect(screen.getByTestId("pane-variables").hidden).toBe(false));
  });

  it("a 409 credential-type conflict renders the remove-first message in the Edit pane", async () => {
    const answer = () => ({
      ok: false,
      status: 409,
      json: async () => ({ error: "conflict", code: "provider_auth.credential_type_conflict", vars: { storedType: "oauth" } }),
    }) as any;
    const { c } = await renderRows([vertexKey], { putAnswer: answer });
    fireEvent.click(screen.getByText("Edit"));
    fireEvent.change(await screen.findByTestId("env-api-key"), { target: { value: "AI-new" } });
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByRole("dialog").textContent).toMatch(/different type \(oauth\).*remove it first/));
    expect(screen.getByTestId("provider-edit")).toBeTruthy();
  });
});

// ── Edit on every row; Sign in again outlives the dialog (add-provider-advanced-settings) ──

describe("Edit on every row (F13)", () => {
  it("subscription, environment, custom endpoint and copy rows each open the dialog; Refresh models only on the custom endpoint", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [
        { id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored", expires: Date.now() + 3 * 86_400_000 },
        { id: "groq", name: "Groq", flowType: "api_key", authenticated: true, configured: true, source: "environment", envVar: "GROQ_API_KEY" },
        { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-…1" },
      ],
      providers: {
        "local-vllm": { baseUrl: "http://x/v1", apiKey: "***", api: "openai-completions" },
        "openai-eu": { copyOf: "openai", apiKey: "", baseUrl: "", api: "" },
      },
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(rows(c)).toHaveLength(5));
    const row = (id: string) => c.container.querySelector(`[data-row-id="${id}"]`) as HTMLElement;

    for (const id of ["anthropic", "groq", "local-vllm", "openai-eu"]) {
      fireEvent.click(within(row(id)).getByText("Edit"));
      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
    expect(within(row("local-vllm")).queryByTestId("provider-refresh-models")).toBeTruthy();
    expect(within(row("openai-eu")).queryByTestId("provider-refresh-models")).toBeNull();
    expect(within(row("anthropic")).queryByTestId("provider-refresh-models")).toBeNull();
    // The copy row reads `base · name` with Edit and Remove.
    expect(row("openai-eu").textContent).toContain("OpenAI · eu");
    expect(within(row("openai-eu")).getByText("Edit")).toBeTruthy();
    expect(menuHas(row("openai-eu"), "Remove")).toBe(true);
  });

  it("a copy row shows the warning the catalogue reports", async () => {
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-…1" }],
      providers: { "openai-eu": { copyOf: "openai", apiKey: "", warning: "needs_key" } },
    };
    const { c } = await renderSection(script);
    await waitFor(() => expect(c.container.querySelector('[data-testid="provider-copy-warning"]')?.textContent).toMatch(/needs a key/i));
  });
});

describe("Sign in again outlives the dialog (F14)", () => {
  it("closing the dialog mid-flow does not end the flow; completion shows the new credential on the row", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const old = Date.now() + 2 * 86_400_000;
    const script: FetchScript = {
      statusGets: 0,
      providersGets: 0,
      statuses: [{ id: "anthropic", name: "Anthropic", flowType: "auth_code", authenticated: true, configured: true, source: "stored", expires: old }],
    };
    const base = stubFetch(script);
    let flowPolls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
      if (url.endsWith("/api/provider-auth/start")) return { ok: true, status: 200, json: async () => ({ flowId: "f1", provider: "anthropic", status: "pending", authUrl: "https://example.test/o" }) } as any;
      if (/\/api\/provider-auth\/flow\/f1$/.test(url) && !init?.method) {
        flowPolls++;
        if (flowPolls >= 1) script.statuses = [{ ...script.statuses![0], expires: Date.now() + 30 * 86_400_000 }];
        return { ok: true, status: 200, json: async () => ({ flowId: "f1", provider: "anthropic", status: flowPolls >= 1 ? "complete" : "pending" }) } as any;
      }
      return base(url, init);
    }));
    const c = render(<ProviderAuthSection />);
    const row = await waitFor(() => {
      const r = c.container.querySelector('[data-row-id="anthropic"]') as HTMLElement | null;
      expect(r).toBeTruthy();
      return r as HTMLElement;
    });
    expect(row.textContent).toMatch(/expires in 1d|expires in 2d/);
    fireEvent.click(within(row).getByText("Edit"));
    fireEvent.click(await screen.findByTestId("sign-in-again"));
    // Close the dialog before the flow completes.
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await vi.advanceTimersByTimeAsync(2100);
    await waitFor(() => expect(c.container.querySelector('[data-row-id="anthropic"]')!.textContent).toMatch(/expires in (29|30)d/));
  });
});
