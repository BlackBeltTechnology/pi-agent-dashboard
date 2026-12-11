import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProviderAuthSection } from "../../components/settings/ProviderAuthSection.js";
import { PROVIDER_AUTH_EVENT, useProvidersReady } from "../useProvidersReady.js";

/**
 * Build a fetch mock that routes by URL:
 *   - /api/providers          → { success, providers }
 *   - /api/provider-auth/status → array of { authenticated }
 */
function mockFetch(opts: {
  providers?: Record<string, { apiKey?: string }>;
  authStatus?: Array<{ authenticated: boolean }>;
  providersFails?: boolean;
  authStatusFails?: boolean;
  packageProviders?: Array<{ id: string; storedCredential: boolean; setUp?: boolean }>;
}) {
  return vi.fn().mockImplementation((url: string) => {
    if (url.includes("/api/provider-auth/status")) {
      if (opts.authStatusFails) return Promise.reject(new Error("fail"));
      return Promise.resolve({
        ok: true,
        json: async () => opts.authStatus ?? [],
      } as any);
    }
    if (url.includes("/api/package-providers")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ state: "ready", failures: [], skipped: [], timedOut: [], providers: opts.packageProviders ?? [] }),
      } as any);
    }
    if (url.includes("/api/providers")) {
      if (opts.providersFails) return Promise.reject(new Error("fail"));
      return Promise.resolve({
        ok: true,
        json: async () => ({ success: true, providers: opts.providers ?? {} }),
      } as any);
    }
    return Promise.reject(new Error(`unexpected fetch: ${url}`));
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useProvidersReady", () => {
  it("starts with loading=true, ready=false, count=0", () => {
    global.fetch = vi.fn().mockReturnValue(new Promise(() => {})) as any;
    const { result } = renderHook(() => useProvidersReady());
    expect(result.current.loading).toBe(true);
    expect(result.current.ready).toBe(false);
    expect(result.current.count).toBe(0);
  });

  it("returns ready=true when any /api/providers entry has non-empty apiKey", async () => {
    global.fetch = mockFetch({
      providers: { anthropic: { apiKey: "sk-abc" }, openai: { apiKey: "" } },
      authStatus: [],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);
    expect(result.current.count).toBe(1);
  });

  it("returns ready=true when /api/provider-auth/status has an authenticated OAuth provider", async () => {
    global.fetch = mockFetch({
      providers: {},
      authStatus: [
        { authenticated: true } as any,
        { authenticated: false } as any,
      ],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);
    expect(result.current.count).toBe(1);
  });

  it("counts both sources when both have credentials", async () => {
    global.fetch = mockFetch({
      providers: { openai: { apiKey: "sk-xyz" } },
      authStatus: [{ authenticated: true } as any],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.count).toBe(2);
    expect(result.current.ready).toBe(true);
  });

  it("counts package providers that are set up (task 8.16; package-provider-setup: setUp, not storedCredential)", async () => {
    global.fetch = mockFetch({
      packageProviders: [{ id: "acme-llm", storedCredential: true, setUp: true }, { id: "b", storedCredential: false, setUp: false }],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);
    expect(result.current.count).toBe(1);
  });

  it("is not ready when the package provider is not set up", async () => {
    global.fetch = mockFetch({ packageProviders: [{ id: "acme-llm", storedCredential: false, setUp: false }] }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(false);
  });

  it("#E51 package rows count per setUp: stored+setUp true, stored+not set up false, host-set+setUp true", async () => {
    const ready = async (row: { storedCredential: boolean; setUp: boolean }) => {
      global.fetch = mockFetch({ packageProviders: [{ id: "p", ...row }] }) as any;
      const { result, unmount } = renderHook(() => useProvidersReady());
      await waitFor(() => expect(result.current.loading).toBe(false));
      const out = { ready: result.current.ready, count: result.current.count };
      unmount();
      return out;
    };
    expect(await ready({ storedCredential: true, setUp: true })).toEqual({ ready: true, count: 1 });
    expect(await ready({ storedCredential: true, setUp: false })).toEqual({ ready: false, count: 0 });
    expect(await ready({ storedCredential: false, setUp: true })).toEqual({ ready: true, count: 1 });
  });

  it("returns ready=false when neither source has credentials", async () => {
    global.fetch = mockFetch({
      providers: { anthropic: { apiKey: "" } },
      authStatus: [{ authenticated: false } as any],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(false);
    expect(result.current.count).toBe(0);
  });

  it("returns ready=false when both endpoints fail", async () => {
    global.fetch = mockFetch({ providersFails: true, authStatusFails: true }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(false);
  });

  it("still reports ready when one endpoint fails but the other has creds", async () => {
    global.fetch = mockFetch({
      providersFails: true,
      authStatus: [{ authenticated: true } as any],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);
  });

  it("refetches on provider-auth-event", async () => {
    let call = 0;
    global.fetch = vi.fn().mockImplementation((url: string) => {
      call++;
      if (url.includes("/api/provider-auth/status")) {
        // first call returns empty, later calls return authenticated
        return Promise.resolve({
          ok: true,
          json: async () => (call <= 3 ? [] : [{ authenticated: true }]),
        } as any);
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({ success: true, providers: {} }),
      } as any);
    }) as any;

    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(false);

    act(() => {
      window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
    });

    await waitFor(() => expect(result.current.ready).toBe(true));
  });
});

// ── dispatch-provider-auth-event ─────────────────────────────────────────
// Hook-side proof of change dispatch-provider-auth-event: the event a SAVE
// PATH dispatches (not a manual dispatch, not a focus) drives the refetch.
// test-plan #D5, #E5, #X4.

/** Hook probe rendering the readiness state for in-DOM assertions. */
function ReadyProbe() {
  const state = useProvidersReady();
  return createElement("div", { "data-testid": "providers-ready" }, JSON.stringify(state));
}

function trackAuthEvents() {
  const events: CustomEvent[] = [];
  const onEvent = (e: Event) => events.push(e as CustomEvent);
  window.addEventListener(PROVIDER_AUTH_EVENT, onEvent);
  return { events, stop: () => window.removeEventListener(PROVIDER_AUTH_EVENT, onEvent) };
}

describe("useProvidersReady — provider-auth-event wiring (dispatch-provider-auth-event)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("D5 a real save path converges the hook to ready=true with no focus event", async () => {
    // Server state: unconfigured until the API-key PUT lands, authenticated
    // afterwards — exactly what the component's dispatch must reveal. The
    // save path is the Add-provider dialog (key entry lives there now).
    let authConfigured = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
      if (url.includes("/api/provider-auth/status")) {
        return {
          ok: true,
          json: async () => (authConfigured
            ? [{ id: "openai", name: "OpenAI", flowType: "api_key", authenticated: true, configured: true }]
            : [{ id: "openai", name: "OpenAI", flowType: "api_key", authenticated: false, configured: false }]),
        } as any;
      }
      if (url.includes("/api/provider-auth/catalogue-ready")) return { ok: true, json: async () => ({ ready: true }) } as any;
      if (url.includes("/api/provider-auth/api-key")) {
        authConfigured = true; // the write landed server-side
        return { ok: true, json: async () => ({ ok: true }) } as any;
      }
      if (url.includes("/api/providers")) return { ok: true, json: async () => ({ success: true, providers: {}, health: {} }) } as any;
      return { ok: false, json: async () => null } as any;
    }));
    const { events, stop } = trackAuthEvents();
    const focusSpy = vi.fn();
    window.addEventListener("focus", focusSpy);
    const { getByText, getByTestId, findByTestId } = render(createElement("div", null,
      createElement(ProviderAuthSection),
      createElement(ReadyProbe),
    ));
    const probe = () => JSON.parse(getByTestId("providers-ready").textContent!);

    await waitFor(() => expect(probe().loading).toBe(false));
    expect(probe().ready).toBe(false);

    // Open the Add-provider dialog, pick the provider, submit a key.
    fireEvent.click(await findByTestId("add-provider-button"));
    fireEvent.click(await waitFor(() => getByText("OpenAI")));
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "sk-wire-1" } });
    fireEvent.click(getByTestId("dialog-submit"));

    await waitFor(() => expect(events).toHaveLength(1));
    await waitFor(() => expect(probe().ready).toBe(true));
    expect(probe().count).toBe(1);
    expect(focusSpy).not.toHaveBeenCalled();
    stop();
    window.removeEventListener("focus", focusSpy);
  });

  it("E5 three dispatches converge to the same state as one", async () => {
    global.fetch = mockFetch({
      providers: {},
      authStatus: [{ authenticated: true } as any],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);
    expect(result.current.count).toBe(1);

    await act(async () => {
      window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
      window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
      window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);
    expect(result.current.count).toBe(1);
  });

  it("X4 a rejected providers refetch does not wedge the hook", async () => {
    global.fetch = mockFetch({
      providersFails: true,
      authStatus: [{ authenticated: true } as any],
    }) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);

    await act(async () => {
      window.dispatchEvent(new CustomEvent(PROVIDER_AUTH_EVENT));
    });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(true);
    expect(result.current.count).toBe(1);
  });
});

// See change: streamline-first-run (design D3); peer auto-install reset removed
// by change: retire-anthropic-messages-bridge.
describe("anthropicAuthenticated tri-state", () => {
  /** Routes status; the test controls anthropic state + status HTTP code. */
  function authFetch(ctl: { status: number; anthropic: boolean }) {
    return vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/provider-auth/status")) {
        if (ctl.status !== 200) return Promise.resolve({ ok: false, status: ctl.status, json: async () => ({}) } as any);
        return Promise.resolve({ ok: true, json: async () => [{ id: "anthropic", authenticated: ctl.anthropic }] } as any);
      }
      return Promise.resolve({ ok: true, json: async () => ({ success: true, providers: {} }) } as any);
    });
  }

  it("is true/false on a successful read and null (unknown) on a failed one", async () => {
    const ctl = { status: 200, anthropic: true };
    global.fetch = authFetch(ctl) as any;
    const { result } = renderHook(() => useProvidersReady());
    await waitFor(() => expect(result.current.anthropicAuthenticated).toBe(true));
    ctl.status = 500;
    act(() => { window.dispatchEvent(new Event(PROVIDER_AUTH_EVENT)); });
    await waitFor(() => expect(result.current.anthropicAuthenticated).toBeNull());
    ctl.status = 200;
    ctl.anthropic = false;
    act(() => { window.dispatchEvent(new Event(PROVIDER_AUTH_EVENT)); });
    await waitFor(() => expect(result.current.anthropicAuthenticated).toBe(false));
  });
});
