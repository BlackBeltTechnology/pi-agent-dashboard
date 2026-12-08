/**
 * Models pages (Default model & roles, Model proxy) over the real `SettingsPanel`.
 * Test names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (tasks 10.3, 10.4).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

type Call = { url: string; method?: string; body?: any };
let calls: Call[];
let config: Record<string, unknown>;
let modelsReply: () => Promise<any>;
let rolesReply: () => Promise<any>;
const headers = { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) };
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, headers, json: () => Promise.resolve(data) });
const fail = (status: number, body: unknown = { success: false }) => Promise.resolve({ ok: false, status, headers, json: () => Promise.resolve(body) });

const baseConfig = { port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "", tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: {} };

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  calls = [];
  config = { ...baseConfig };
  modelsReply = () => ok({ success: true, data: [{ provider: "anthropic", id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5" }] });
  rolesReply = () => fail(500);
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url === "/api/config" && !init?.method) return ok({ success: true, data: config });
    if (url === "/api/config" && init?.method === "PUT") return ok({ success: true });
    if (url.endsWith("/api/pi-settings")) return ok({ success: true, settings: {}, raw: "{}", etag: "e1", themes: [], legacyCredentials: [] });
    if (url.endsWith("/api/models")) return modelsReply();
    if (url.endsWith("/api/roles")) return rolesReply();
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return fail(404, null);
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open(p: string) {
  window.history.replaceState({}, "", p);
  render(<SettingsPanel />);
  await screen.findByTestId("settings-nav-rail");
}
/** Pick a model from the Default model dropdown (there is no recommended-model button). */
async function pickModel(scope: HTMLElement, id: string) {
  fireEvent.click(within(scope).getByTestId("model-selector-button"));
  const row = (await screen.findAllByTestId("model-row")).find((r) => r.textContent?.includes(id));
  if (!row) throw new Error(`no model row ${id}`);
  fireEvent.click(row);
}
const puts = () => calls.filter((c) => c.url === "/api/config" && c.method === "PUT");

describe("19.28 AE28 Missing Default model is flagged in one sweep", () => {
  it("flags it ONCE (the rail pill only: no notice, no row pill), then clears it after picking a model and Save", async () => {
    await open("/settings/default-model");
    await screen.findByTestId("default-model");
    expect(screen.queryByTestId("no-default-model")).toBeNull();
    expect(within(screen.getByTestId("settings-content")).queryByText("Not set")).toBeNull();
    const pill = await screen.findByTestId("nav-default-model-not-set");
    expect(pill.textContent).toBe("Not set");
    await pickModel(await screen.findByTestId("default-model"), "claude-sonnet-5-5");
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].body.defaultModel).toBe("anthropic/claude-sonnet-5-5");
    await waitFor(() => expect(screen.queryByTestId("nav-default-model-not-set")).toBeNull());
  });

  it("shows no pill when a Default model is saved", async () => {
    config = { ...baseConfig, defaultModel: "anthropic/claude-sonnet-5-5" };
    await open("/settings/default-model");
    await screen.findByTestId("default-model");
    expect(screen.queryByTestId("no-default-model")).toBeNull();
    expect(screen.queryByTestId("nav-default-model-not-set")).toBeNull();
  });
});

describe("19.181 AX7 Catalogue-unavailable callout", () => {
  it("notice on a 503 and on a network error; none for an empty list", async () => {
    modelsReply = () => fail(503, { error: "MODEL_PROXY_RUNTIME_MISSING" });
    await open("/settings/default-model");
    expect(await screen.findByTestId("default-model-catalogue-unavailable")).toBeTruthy();
    cleanup();
    modelsReply = () => Promise.reject(new Error("network"));
    await open("/settings/default-model");
    expect(await screen.findByTestId("default-model-catalogue-unavailable")).toBeTruthy();
    cleanup();
    modelsReply = () => ok({ success: true, data: [] });
    await open("/settings/default-model");
    await screen.findByTestId("default-model");
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());
    expect(screen.queryByTestId("default-model-catalogue-unavailable")).toBeNull();
  });
});

describe("19.182 AX8 Roles API absent", () => {
  it("shows the @planning token with no Roles tab, follow hint or fallback notice", async () => {
    config = { ...baseConfig, defaultModel: "@planning" };
    rolesReply = () => fail(500);
    await open("/settings/default-model");
    const row = await screen.findByTestId("default-model");
    await waitFor(() => expect(row.textContent).toContain("@planning"));
    expect(screen.queryByRole("tab", { name: "Roles" })).toBeNull();
    expect(screen.queryByTestId("default-model-follows")).toBeNull();
    expect(screen.queryByTestId("default-model-dangling")).toBeNull();
  });
});

describe("19.27 AE27 Default model & roles is the one home", () => {
  const PAGES = ["providers", "default-model", "model-proxy", "add-ons", "library", "services", "openspec", "pi", "server", "other-dashboards", "developer"];

  it("exactly one control bound to defaultModel (on default-model); pi and Model proxy only link to it", async () => {
    config = { ...baseConfig, defaultModel: "anthropic/claude-sonnet-5-5", modelProxy: { enabled: true } };
    let bound = 0;
    for (const page of PAGES) {
      await open(`/settings/${page}`);
      await screen.findByTestId("settings-content");
      await waitFor(() => expect(screen.getByTestId("settings-page-header")).toBeTruthy());
      if (page === "default-model") await screen.findByTestId("default-model");
      if (page === "model-proxy") {
        const row = await screen.findByTestId("proxy-default");
        expect(within(row).getByText("Follows default model")).toBeTruthy();
        const link = within(row).getByRole("button", { name: "Open in Models" });
        bound += document.querySelectorAll('[data-testid="default-model"]').length;
        fireEvent.click(link);
        await waitFor(() => expect(window.location.pathname).toBe("/settings/default-model"));
        await screen.findByTestId("default-model");
        cleanup();
        continue;
      }
      if (page === "pi") {
        const pi = await screen.findByTestId("pi-settings-link-defaultProvider / defaultModel / defaultThinkingLevel");
        expect(pi.textContent).toBe("Open in Models");
      }
      bound += document.querySelectorAll('[data-testid="default-model"]').length;
      cleanup();
    }
    expect(bound).toBe(1);
  });
});
