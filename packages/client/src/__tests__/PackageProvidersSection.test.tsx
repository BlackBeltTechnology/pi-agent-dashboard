import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

afterEach(() => vi.restoreAllMocks());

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
