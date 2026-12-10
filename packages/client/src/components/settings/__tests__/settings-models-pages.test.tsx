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

async function open(p: string, props: Record<string, unknown> = {}) {
  window.history.replaceState({}, "", p);
  render(<SettingsPanel {...props} />);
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

// settings-hotfix 8.1 / 8.2 (test-plan #H5, #H6): the Default model selector carries the thinking level.
describe("H5 Default model selector sets the thinking level", () => {
  const level = (levels: string[]) => ({ provider: "anthropic", id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", supportedThinkingLevels: levels });
  const rolesBody = (planning: string | null, active: string | null = "Free", thinkingLevel?: string) => ({
    object: "list",
    data: [
      { preset: null, active: active === null, roles: [planning ? { role: "planning", assigned: true, model: planning, ...(thinkingLevel ? { thinkingLevel } : {}) } : { role: "planning", assigned: false }, { role: "validate", assigned: false }] },
      { preset: "Free", active: active === "Free", roles: [] },
    ],
  });
  const noRow = () => {
    expect(screen.queryByTestId("thinking")).toBeNull();
    expect(screen.queryByText("Thinking level", { selector: "span,label,div" })).toBeNull();
    expect(screen.queryByTestId("default-model-follows")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Follows|Switching preset/);
  };

  it("(a) offers exactly the model's levels and persists the pick", async () => {
    // Supported levels come from the session model list (catalogue rows cannot carry them).
    modelsReply = () => ok({ success: true, data: [level(["off", "low", "high"])] });
    config = { ...baseConfig, defaultModel: "anthropic/claude-sonnet-5-5", defaultThinkingLevel: "" };
    await open("/settings/default-model", { availableModels: [level(["off", "low", "high"])] });
    const row = await screen.findByTestId("default-model");
    noRow();
    await waitFor(() => expect(within(row).getByTestId("model-chip-level").textContent).toContain("off"));
    fireEvent.click(within(row).getByTestId("model-selector-button"));
    const group = await screen.findByTestId("model-level-group");
    const offered = () => Array.from(group.querySelectorAll("[data-level]")).map((b) => b.getAttribute("data-level"));
    await waitFor(() => expect(offered()).toEqual(["off", "low", "high"]));
    fireEvent.click(group.querySelector('[data-level="high"]')!);
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].body).toEqual({ defaultThinkingLevel: "high" });
    expect(within(await screen.findByTestId("default-model")).getByTestId("model-chip-level").textContent).toContain("high");
  });

  it("(b) a role default shows the role's level tagged role; stored level stays empty", async () => {
    modelsReply = () => ok({ success: true, data: [level(["off", "low", "medium", "high"])] });
    rolesReply = () => ok(rolesBody("anthropic/claude-sonnet-5-5", "Free", "medium"));
    config = { ...baseConfig, defaultModel: "@planning", defaultThinkingLevel: "" };
    await open("/settings/default-model");
    const row = await screen.findByTestId("default-model");
    await waitFor(() => expect(within(row).getByTestId("model-chip-level").textContent).toContain("medium"));
    expect(within(row).getByTestId("thinking-tag").textContent).toBe("role");
    expect(row.textContent).toContain("@planning");
    noRow();
    expect(puts()).toHaveLength(0);
  });

  it("(c) a role with an unknown level shows no level and never off", async () => {
    modelsReply = () => ok({ success: true, data: [level(["off", "low", "high"])] });
    rolesReply = () => ok(rolesBody("anthropic/claude-sonnet-5-5"));
    config = { ...baseConfig, defaultModel: "@planning", defaultThinkingLevel: "" };
    await open("/settings/default-model");
    const row = await screen.findByTestId("default-model");
    await waitFor(() => expect(within(row).getByTestId("model-trigger-role-ref")).toBeTruthy());
    expect(within(row).queryByTestId("model-chip-level")).toBeNull();
    expect(row.textContent).not.toMatch(/\boff\b/);
    noRow();
  });

  it("(d) no Default model: level locked to off, stored empty", async () => {
    await open("/settings/default-model");
    const row = await screen.findByTestId("default-model");
    await waitFor(() => expect(within(row).getByTestId("model-chip-level").textContent).toContain("off"));
    noRow();
    fireEvent.click(within(row).getByTestId("model-selector-button"));
    const group = await screen.findByTestId("model-level-group");
    expect(Array.from(group.querySelectorAll("[data-level]")).map((b) => b.getAttribute("data-level"))).toEqual(["off"]);
    expect(puts()).toHaveLength(0);
  });
});

describe("H6 Unresolved role Default model warning", () => {
  const body = { object: "list", data: [{ preset: null, active: false, roles: [{ role: "validate", assigned: false }] }, { preset: "Free", active: true, roles: [] }] };
  it("(a) roles API 200 → one warning naming the role, the preset and pi's default", async () => {
    config = { ...baseConfig, defaultModel: "@validate", defaultThinkingLevel: "" };
    rolesReply = () => ok(body);
    await open("/settings/default-model");
    const notice = await screen.findByTestId("default-model-dangling");
    expect(screen.getAllByTestId("default-model-dangling")).toHaveLength(1);
    expect(notice.textContent).toContain("@validate");
    expect(notice.textContent).toContain("Free");
    expect(notice.textContent).toContain("pi's own default model");
  });
  it("(b) roles API 500 → no such notice", async () => {
    config = { ...baseConfig, defaultModel: "@validate", defaultThinkingLevel: "" };
    rolesReply = () => fail(500);
    await open("/settings/default-model");
    await screen.findByTestId("default-model");
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/api/roles"))).toBe(true));
    expect(screen.queryByTestId("default-model-dangling")).toBeNull();
  });
});
