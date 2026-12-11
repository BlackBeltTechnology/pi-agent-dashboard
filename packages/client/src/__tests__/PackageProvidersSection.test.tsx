import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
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
  setUp: true,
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

const K1 = { ...acme, id: "kind-lit-key", displayName: "Lit Key", keySource: "set by the package", inputs: [], setUp: true };
const K2 = {
  id: "kind-env-key", displayName: "Env Key", origin: "package" as const, source: "npm:kinds", models: [{ id: "m1" }],
  keySource: "KIND_ENV_KEY", keySourceUnset: ["KIND_ENV_KEY"], storedCredential: false, setUp: false, canRefresh: true,
  inputs: [{ name: "KIND_ENV_KEY", from: "key" as const, set: false, reserved: false }],
  authMethods: [{ kind: "api_key" as const, name: "API key", form: "key" as const }],
};
const K11 = {
  id: "kind-native-ambient", displayName: "Native Ambient", origin: "package" as const, source: "npm:kinds", models: [{ id: "m1" }],
  keySource: "none", storedCredential: false, setUp: false, authMethods: [],
  inputs: [{ name: "KIND_NATIVE_KEY", from: "key" as const, set: false, reserved: false }],
};
const K15 = { id: "kind-openai", displayName: "OpenAI clash", origin: "package" as const, source: "npm:kinds", models: [], keySource: "none", storedCredential: false, warning: { kind: "name_taken" as const, ownerKind: "builtin" as const, owner: "openai" } };
const SESSION = { id: "a-llm", displayName: "A LLM", origin: "session" as const, cwd: "/work", models: [], keySource: "none", storedCredential: false, setUp: false };

function apiOf(...entries: object[]): PackageProvidersApi {
  return {
    data: { state: "ready", failures: [], skipped: [], timedOut: [], providers: entries as never[] },
    refreshing: new Set(),
    refetch: vi.fn().mockResolvedValue(undefined),
    refreshModels: vi.fn().mockResolvedValue(undefined),
  };
}
const row = (id: string) => within(document.querySelector(`[data-row-id="${id}"]`) as HTMLElement);

describe("PackageProvidersSection rows (package-provider-setup)", () => {
  it("#F1 set up / not set up / host-only / warning / session rows", () => {
    render(<PackageProvidersSection api={apiOf(K1, K2, K11, K15, SESSION)} />);
    // K1: set up → model count, Edit, Refresh models
    expect(row("kind-lit-key").getByTestId("package-provider-pill").textContent).toContain("2 models");
    expect(row("kind-lit-key").getByTestId("package-provider-edit")).toBeTruthy();
    expect(row("kind-lit-key").getByTestId("package-provider-refresh")).toBeTruthy();
    expect(row("kind-lit-key").queryByTestId("package-provider-needs-setup")).toBeNull();
    // K2: not set up with a method
    expect(row("kind-env-key").getByTestId("package-provider-pill").textContent).toBe("Not set up");
    expect(row("kind-env-key").getByTestId("package-provider-needs").textContent).toContain("KIND_ENV_KEY");
    expect(row("kind-env-key").getByTestId("package-provider-needs-setup")).toBeTruthy();
    expect(row("kind-env-key").getByTestId("package-provider-pill").textContent).not.toMatch(/model/);
    expect(row("kind-env-key").queryByTestId("package-provider-refresh")).toBeNull();
    expect(row("kind-env-key").queryByTestId("package-provider-edit")).toBeNull();
    // K11: no method → host guidance, no button
    expect(row("kind-native-ambient").getByTestId("package-provider-host-guidance").textContent).toContain("KIND_NATIVE_KEY");
    expect(row("kind-native-ambient").queryByTestId("package-provider-needs-setup")).toBeNull();
    // K15: warning keeps its text and offers neither
    expect(row("kind-openai").getByTestId("package-provider-warning").textContent).toContain("kind-openai");
    expect(row("kind-openai").queryByTestId("package-provider-needs-setup")).toBeNull();
    expect(row("kind-openai").queryByTestId("package-provider-edit")).toBeNull();
    // session entry, not set up → Needs setup
    expect(row("a-llm").getByTestId("package-provider-needs-setup")).toBeTruthy();
  });

  it("#F1b K8 signed in, OAUTH_ORG unset: Not set up, needs line names OAUTH_ORG only, Edit and Needs setup both shown", () => {
    const K8 = {
      ...K2, id: "oauth-only", displayName: "OAuth Only", storedCredential: true, storedCredentialType: "oauth" as const, setUp: false,
      keySource: "none", keySourceUnset: undefined, inputs: [{ name: "OAUTH_ORG", from: "header" as const, set: false, reserved: false }],
      authMethods: [{ kind: "oauth" as const, name: "Acme" }],
    };
    render(<PackageProvidersSection api={apiOf(K8)} />);
    const r = row("oauth-only");
    expect(r.getByTestId("package-provider-pill").textContent).toBe("Not set up");
    expect(r.getByTestId("package-provider-needs").textContent).toBe("Needs OAUTH_ORG");
    expect(r.getByTestId("package-provider-edit")).toBeTruthy();
    expect(r.getByTestId("package-provider-needs-setup")).toBeTruthy();
    expect(r.queryByTestId("package-provider-refresh")).toBeNull();
  });

  it("warned rows have no Refresh models", () => {
    render(<PackageProvidersSection api={api({ ...acme, warning: { kind: "command_value", field: "apiKey" } })} />);
    expect(screen.queryByTestId("package-provider-refresh")).toBeNull();
    expect(screen.getByTestId("package-provider-warning")).toBeTruthy();
  });
});

describe("PackageProvidersSection writes (package-provider-setup)", () => {
  const openKeyPane = (entry: object = K2) => {
    const a = apiOf(entry);
    render(<PackageProvidersSection api={a} />);
    fireEvent.click(screen.getByTestId("package-provider-needs-setup"));
    return a;
  };
  const saveKey = async (key: string) => {
    fireEvent.change(await screen.findByTestId("env-api-key"), { target: { value: key } });
    fireEvent.click(screen.getByTestId("dialog-submit"));
  };

  it("#F20 one provider-auth-event per successful save; a refused save dispatches none", async () => {
    const puts: Array<{ ok: boolean }> = [{ ok: true }, { ok: false }];
    global.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT" && String(url).endsWith("/api/package-providers/kind-env-key/credential")) {
        const r = puts.shift() ?? { ok: true };
        return r.ok
          ? ({ ok: true, status: 200, json: async () => ({ ok: true }) } as never)
          : ({ ok: false, status: 400, json: async () => ({ error: "nope", code: "provider_auth.package_key_required" }) } as never);
      }
      return { ok: true, status: 200, json: async () => ({}) } as never;
    }) as never;
    const onAuth = vi.fn();
    window.addEventListener(PROVIDER_AUTH_EVENT, onAuth);
    openKeyPane();
    await saveKey("k1");
    await waitFor(() => expect(onAuth).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId("provider-add-dialog")).toBeNull());
    fireEvent.click(screen.getByTestId("package-provider-needs-setup"));
    await saveKey("k2");
    expect((await screen.findByTestId("dialog-error")).textContent).toMatch(/key/i);
    expect(onAuth).toHaveBeenCalledTimes(1);
    window.removeEventListener(PROVIDER_AUTH_EVENT, onAuth);
  });

  it("#F21 after a save the list is re-read and the row shows its model count and Edit", async () => {
    global.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) as never) as never;
    function Host() {
      const [entries, setEntries] = useState<object[]>([K2]);
      const a: PackageProvidersApi = {
        ...apiOf(...entries),
        refetch: async () => setEntries([{ ...K2, setUp: true, storedCredential: true, inputs: [{ ...K2.inputs[0], set: true }] }]),
      };
      return <PackageProvidersSection api={a} />;
    }
    render(<Host />);
    fireEvent.click(screen.getByTestId("package-provider-needs-setup"));
    await saveKey("k1");
    await waitFor(() => expect(row("kind-env-key").getByTestId("package-provider-edit")).toBeTruthy());
    expect(row("kind-env-key").getByTestId("package-provider-pill").textContent).toContain("1 model");
    expect(row("kind-env-key").queryByTestId("package-provider-needs-setup")).toBeNull();
  });
});

describe("PackageProvidersSection row buttons match the built-in provider rows", () => {
  it("Refresh models carries the refresh icon, the hint and the faded disabled style; Edit is a plain kit button", () => {
    render(<PackageProvidersSection api={api()} />);
    const refresh = screen.getByTestId("package-provider-refresh");
    expect(refresh.querySelector("svg")).not.toBeNull();
    expect(refresh.getAttribute("title")).toBe("Re-fetch this provider's model list in every session");
    expect(refresh.className).toContain("disabled:opacity-50");
    expect(screen.getByTestId("package-provider-edit").className).toContain("disabled:opacity-50");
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
