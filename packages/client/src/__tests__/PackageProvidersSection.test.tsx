import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PackageProvidersSection } from "../components/settings/PackageProvidersSection.js";
import type { PackageProvidersApi } from "../hooks/usePackageProviders.js";
import { PROVIDER_AUTH_EVENT } from "../hooks/useProvidersReady.js";

const acme = {
  id: "acme-llm",
  displayName: "Acme LLM",
  origin: "package" as const,
  source: "npm:@acme/pi-provider",
  models: [{ id: "m1" }, { id: "m2" }],
  keySource: "none",
  baseUrl: "http://127.0.0.1:8480/v1",
  storedCredential: false,
  canRefresh: true,
};

function api(entry: object = acme): PackageProvidersApi {
  return {
    data: { state: "ready", failures: [], skipped: [], timedOut: [], providers: [entry as never] },
    refreshing: new Set(),
    refetch: vi.fn().mockResolvedValue(undefined),
    refreshModels: vi.fn().mockResolvedValue(undefined),
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("PackageProvidersSection Details", () => {
  it("Add key PUTs /api/provider-auth/api-key and announces provider-auth-event", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
    global.fetch = fetchMock as never;
    const onAuth = vi.fn();
    window.addEventListener(PROVIDER_AUTH_EVENT, onAuth);
    render(<PackageProvidersSection api={api()} />);
    expect(screen.getByTestId("package-provider-pill").textContent).toContain("2 models");
    fireEvent.click(screen.getByTestId("package-provider-details"));
    expect(screen.queryByText(/Save/)).toBeNull();
    fireEvent.change(screen.getByTestId("package-provider-key-input"), { target: { value: "sk-new" } });
    fireEvent.click(screen.getByTestId("package-provider-add-key-button"));
    await waitFor(() => expect(onAuth).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/provider-auth/api-key");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ provider: "acme-llm", key: "sk-new" });
    window.removeEventListener(PROVIDER_AUTH_EVENT, onAuth);
  });

  it("stored OAuth credential offers Sign out and the /login hint, no Add key", () => {
    render(<PackageProvidersSection api={api({ ...acme, keySource: "stored credential", storedCredential: true, hasOAuth: true })} />);
    fireEvent.click(screen.getByTestId("package-provider-details"));
    expect(screen.getByTestId("package-provider-remove-credential").textContent).toContain("Sign out");
    expect(screen.getByTestId("package-provider-login-hint").textContent).toContain("/login acme-llm");
    expect(screen.queryByTestId("package-provider-add-key")).toBeNull();
  });

  it("warned rows have no Refresh models", () => {
    render(<PackageProvidersSection api={api({ ...acme, warning: { kind: "command_value", field: "apiKey" } })} />);
    expect(screen.queryByTestId("package-provider-refresh")).toBeNull();
    expect(screen.getByTestId("package-provider-warning")).toBeTruthy();
  });
});

// ── Details runs the sign-in methods (settings-fixes-r2 D14; #E69–#E73, #F14) ──
describe("PackageProvidersSection Details: sign-in methods", () => {
  const methods = [
    { kind: "oauth" as const, name: "Acme" },
    { kind: "api_key" as const, name: "API key" },
  ];
  const withMethods = (over: object = {}) => ({ ...acme, hasOAuth: true, authMethods: methods, ...over });
  const open = (entry: object) => {
    const a = api(entry);
    render(<PackageProvidersSection api={a} />);
    fireEvent.click(screen.getByTestId("package-provider-details"));
    return a;
  };
  const json = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });
  const flowStatus = (over: object = {}) => ({ flowId: "f1", provider: "acme-llm", status: "pending", pending: { kind: "secret", message: "Enter API key" }, ...over });

  it("#E69 shows one button per method and no /login hint", () => {
    open(withMethods());
    expect(screen.getByRole("button", { name: "Sign in with Acme" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "API key" })).toBeTruthy();
    expect(screen.queryByTestId("package-provider-login-hint")).toBeNull();
    expect(screen.queryByTestId("package-provider-add-key")).toBeNull();
  });

  it("#F14 a started flow completes → provider-auth-event + refetch; cancel returns to the buttons", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    let phase: "pending" | "complete" = "pending";
    global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([String(url), init]);
      if (String(url).endsWith("/sign-in")) return json(flowStatus());
      if (init?.method === "DELETE") return { ok: true, status: 204, json: async () => ({}) };
      if (String(url).includes("/input")) return json({ ok: true });
      return json(flowStatus({ status: phase }));
    }) as never;
    const onAuth = vi.fn();
    window.addEventListener(PROVIDER_AUTH_EVENT, onAuth);
    const a = open(withMethods());
    fireEvent.click(screen.getByRole("button", { name: "API key" }));
    const [startUrl, startInit] = calls[0];
    expect(startUrl).toContain("/api/package-providers/acme-llm/sign-in");
    expect(JSON.parse(String(startInit?.body))).toEqual({ method: "api_key" });
    const field = (await screen.findByTestId("dialog-input-field")) as HTMLInputElement;
    expect(field.type).toBe("password");
    expect(screen.queryByRole("button", { name: "Sign in with Acme" })).toBeNull();

    // cancel returns to the method buttons
    fireEvent.click(screen.getByTestId("dialog-cancel"));
    await screen.findByRole("button", { name: "Sign in with Acme" });
    expect(calls.some(([u, i]) => u.includes("/api/provider-auth/flow/f1") && i?.method === "DELETE")).toBe(true);
    expect(onAuth).not.toHaveBeenCalled();

    // start again; completion announces the change exactly once and refetches
    fireEvent.click(screen.getByRole("button", { name: "API key" }));
    await screen.findByTestId("dialog-input-field");
    phase = "complete";
    await waitFor(() => expect(onAuth).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(a.refetch).toHaveBeenCalled();
    window.removeEventListener(PROVIDER_AUTH_EVENT, onAuth);
  }, 15_000);

  it("#E70 a stored api key disables the oauth button with a remove-first note; action reads Remove key", () => {
    open(withMethods({ storedCredential: true, storedCredentialType: "api_key", keySource: "stored credential" }));
    expect((screen.getByRole("button", { name: "Sign in with Acme" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("package-provider-signin-conflict").textContent).toMatch(/remove/i);
    expect(screen.getByTestId("package-provider-remove-credential").textContent).toContain("Remove key");
  });

  it("#E71 an unset key variable is flagged in the key source", () => {
    open(withMethods({ keySource: "ACME_API_KEY", keySourceUnset: ["ACME_API_KEY"] }));
    expect(screen.getByTestId("package-provider-facts").textContent).toContain("ACME_API_KEY (not set)");
  });

  it("#E72 a session entry keeps Add key + the /login hint and has no method buttons", () => {
    open({ id: "a-llm", displayName: "A LLM", origin: "session", cwd: "/work", models: [], keySource: "none", storedCredential: false, hasOAuth: true });
    expect(screen.getByTestId("package-provider-add-key")).toBeTruthy();
    expect(screen.getByTestId("package-provider-login-hint").textContent).toContain("/login a-llm");
    expect(screen.queryByRole("button", { name: /Sign in with/ })).toBeNull();
  });

  it("#E73 completion dispatches exactly one provider-auth-event with no credential in its detail", async () => {
    // Fake timers (auto-advancing, so waitFor still polls) let the test step past every poll interval
    // deterministically instead of sleeping, to prove no later poll dispatches a second event.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    global.fetch = vi.fn(async (url: string) =>
      String(url).endsWith("/sign-in") ? json(flowStatus({ status: "complete", pending: undefined })) : json({}),
    ) as never;
    const events: CustomEvent[] = [];
    const on = (e: Event) => events.push(e as CustomEvent);
    window.addEventListener(PROVIDER_AUTH_EVENT, on);
    open(withMethods());
    fireEvent.click(screen.getByRole("button", { name: "Sign in with Acme" }));
    await waitFor(() => expect(events).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0].detail ?? null)).not.toMatch(/sk-|key|refresh|access/i);
    window.removeEventListener(PROVIDER_AUTH_EVENT, on);
    vi.useRealTimers();
  });
});

describe("PackageProvidersSection row buttons match the built-in provider rows", () => {
  it("Refresh models carries the refresh icon, the hint and the faded disabled style; Details is a plain kit button", () => {
    render(<PackageProvidersSection api={api()} />);
    const refresh = screen.getByTestId("package-provider-refresh");
    expect(refresh.querySelector("svg")).not.toBeNull();
    expect(refresh.getAttribute("title")).toBe("Re-fetch this provider's model list in every session");
    expect(refresh.className).toContain("disabled:opacity-50");
    expect(screen.getByTestId("package-provider-details").className).toContain("disabled:opacity-50");
  });

  it("a refreshing row spins the icon and disables the button", () => {
    const a = api();
    a.refreshing = new Set(["acme-llm"]);
    render(<PackageProvidersSection api={a} />);
    const refresh = screen.getByTestId("package-provider-refresh") as HTMLButtonElement;
    expect(refresh.disabled).toBe(true);
    expect(refresh.querySelector("svg")?.getAttribute("class") ?? "").toContain("animate-spin");
  });
});
