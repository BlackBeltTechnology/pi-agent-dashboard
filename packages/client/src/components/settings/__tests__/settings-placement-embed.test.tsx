/**
 * Plugin settings placement `embed` through the real `SettingsPanel`: a first-party plugin's
 * `settings-section` renders as a section of its host page, with a host-owned "<name> add-on"
 * switch under Advanced, no rail entry, and its own page redirecting to the host page. Core names
 * no plugin: the fixtures use made-up ids. See change: settings-plugin-page-placement-seam.
 */
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

const headers = { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) };
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, headers, json: () => Promise.resolve(data) });
const fail = (status: number) => Promise.resolve({ ok: false, status, headers, json: () => Promise.resolve({ success: false }) });
const baseConfig = { port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "", tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: {}, defaultModel: "anthropic/claude-sonnet-5-5" };

type Placement = Record<string, unknown>;
const plugin = (id: string, displayName: string, placement: Placement | undefined, over: { firstParty?: boolean; enabled?: boolean } = {}) => ({
  id,
  displayName,
  firstParty: over.firstParty ?? true,
  claims: [{ slot: "settings-section", component: `${id}Settings`, ...(placement ? { placement } : {}) }],
  dependsOn: [],
  dependents: [],
  status: { id, displayName, enabled: over.enabled ?? true, loaded: true, claims: 1, missingRequirements: [] },
});
let plugins: unknown[];
let puts: { url: string; body: unknown }[];

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  plugins = [];
  puts = [];
  vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string; body?: string }) => {
    if (init?.method && init.method !== "GET") puts.push({ url, body: init.body ? JSON.parse(init.body) : undefined });
    if (url === "/api/config" && !init?.method) return ok({ success: true, data: baseConfig });
    if (url.endsWith("/api/models")) return ok({ success: true, data: [] });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins });
    if (url.includes("/api/plugins/") && url.endsWith("/toggle")) return ok({ success: true });
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    return fail(404);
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
  await act(async () => {});
}

describe("placement embed (settings-plugin-page-placement-seam)", () => {
  // Review B1 (add-platform-scoped-plugin-requirements): an embedded plugin on an unsupported OS renders no section.
  it("EM-unsupported: no section for a plugin whose manifest platforms omit the host OS; the switch stays", async () => {
    const p = plugin("budgetx", "Budget X", { kind: "embed", page: "default-model", title: "Budgets" });
    plugins = [{ ...p, status: { ...p.status, loaded: false, unsupportedPlatform: true, hostPlatform: "win32" } }];
    await open("/settings/default-model");
    const advanced = await screen.findByTestId("settings-advanced");
    expect(screen.queryByTestId("embedded-plugin-budgetx")).toBeNull();
    act(() => within(advanced).getByRole("button", { name: /Advanced/ }).click());
    expect(within(advanced).getByText("Budget X add-on")).toBeTruthy();
  });

  it("EM1: renders a titled section on the host page, a host switch under Advanced, and no rail entry", async () => {
    plugins = [plugin("budgetx", "Budget X", { kind: "embed", page: "default-model", title: "Budgets" })];
    await open("/settings/default-model");
    const section = await screen.findByTestId("embedded-plugin-budgetx");
    expect(within(section).getByRole("heading", { name: "Budgets" })).toBeTruthy();
    const rail = screen.getByTestId("settings-nav-rail");
    expect(within(rail).queryByTestId("nav-plugin-budgetx")).toBeNull();
    expect(within(rail).queryByTestId("nav-promoted-budgetx")).toBeNull();
    // The host-owned switch sits under Advanced.
    const advanced = screen.getByTestId("settings-advanced");
    act(() => within(advanced).getByRole("button", { name: /Advanced/ }).click());
    expect(within(advanced).getByText("Budget X add-on")).toBeTruthy();
  });

  it("EM2: a third-party or non-allowlisted embed stays an Add-on settings page", async () => {
    plugins = [
      plugin("acme", "Acme", { kind: "embed", page: "default-model", title: "Acme" }, { firstParty: false }),
      plugin("srv", "Srv", { kind: "embed", page: "server", title: "Srv" }),
    ];
    await open("/settings/default-model");
    await waitFor(() => expect(screen.getByTestId("settings-nav-rail").textContent).toContain("Add-on settings"));
    expect(screen.queryByTestId("embedded-plugin-acme")).toBeNull();
    expect(screen.queryByTestId("embedded-plugin-srv")).toBeNull();
  });

  it("EM3: the plugin's own page redirects to its host page", async () => {
    plugins = [plugin("budgetx", "Budget X", { kind: "embed", page: "default-model", title: "Budgets" })];
    await open("/settings/plugins/budgetx");
    await waitFor(() => expect(window.location.pathname).toBe("/settings/default-model"));
  });

  it("EM4: a disabled embedded plugin hides its section but keeps the Advanced switch, off", async () => {
    plugins = [plugin("budgetx", "Budget X", { kind: "embed", page: "default-model", title: "Budgets" }, { enabled: false })];
    await open("/settings/default-model");
    await screen.findByTestId("settings-advanced");
    expect(screen.queryByTestId("embedded-plugin-budgetx")).toBeNull();
    const advanced = screen.getByTestId("settings-advanced");
    act(() => within(advanced).getByRole("button", { name: /Advanced/ }).click());
    const sw = within(advanced).getByRole("switch", { name: /Budget X add-on/ });
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });

  it("EM5: Library renders embeds on the Skills tab only", async () => {
    plugins = [plugin("atlasx", "Atlas X", { kind: "embed", page: "library", title: "Atlas" })];
    await open("/settings/library/skills");
    expect(await screen.findByTestId("embedded-plugin-atlasx")).toBeTruthy();
    cleanup();
    await open("/settings/library/agents");
    expect(screen.queryByTestId("embedded-plugin-atlasx")).toBeNull();
  });

  it("EM5b: an embed body carrying [data-section-empty] collapses its host section title", async () => {
    plugins = [plugin("atlasx", "Atlas X", { kind: "embed", page: "library", title: "Atlas" })];
    await open("/settings/library/skills");
    const section = await screen.findByTestId("embedded-plugin-atlasx");
    const wrap = section.parentElement as HTMLElement;
    expect(wrap.hidden).toBe(false);
    const marker = document.createElement("div");
    marker.setAttribute("data-section-empty", "");
    await act(async () => {
      screen.getByTestId("plugin-page-body-atlasx").appendChild(marker);
    });
    await waitFor(() => expect(wrap.hidden).toBe(true));
    await act(async () => { marker.remove(); });
    await waitFor(() => expect(wrap.hidden).toBe(false));
  });

  it("EM6: settings search finds an embedded section by its title and opens the host page", async () => {
    plugins = [plugin("budgetx", "Budget X", { kind: "embed", page: "default-model", title: "Budgets" })];
    await open("/settings/chat");
    const { fireEvent } = await import("@testing-library/react");
    fireEvent.change(screen.getByTestId("settings-search"), { target: { value: "budgets" } });
    // pi's own "Thinking budget" rows (System › pi) also hold "budgets"; the embedded section is the one on Default model.
    const hit = await screen.findByTestId("search-hit-embedded-plugin-budgetx");
    expect(hit.closest('[role="group"]')?.getAttribute("aria-label")).toBe("Models › Default model & roles");
  });
});
