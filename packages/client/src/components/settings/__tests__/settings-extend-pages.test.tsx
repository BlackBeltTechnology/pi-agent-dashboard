/**
 * Extend pages (Add-ons, Library, Services, OpenSpec) over the real `SettingsPanel`.
 * Test names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (tasks 11.1-11.3).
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

const issues = vi.hoisted(() => ({
  count: 0,
  pluginIssues: [] as Array<Record<string, unknown>>,
}));
vi.mock("../../../hooks/useAddonIssues.js", () => ({
  useAddonIssues: () => ({ count: issues.count, health: null, pluginIssues: issues.pluginIssues, refresh: vi.fn().mockResolvedValue(undefined) }),
}));

type Call = { url: string; method?: string; body?: any };
let calls: Call[];
let catalog: Array<Record<string, unknown>>;
const feature = (id: string, displayName: string, extra: Record<string, unknown> = {}) => ({
  id, displayName, description: `${displayName} description`, kind: "dashboard-only", origin: "first-party", authorLabels: [],
  state: "on", packages: [], requires: [], requiredBy: [], ...extra,
});
let config: Record<string, unknown>;
const headers = { get: (k: string) => (k.toLowerCase() === "content-type" ? "application/json" : null) };
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, headers, json: () => Promise.resolve(data) });
const baseConfig = { port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "", tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: {} };

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  calls = [];
  issues.count = 0;
  issues.pluginIssues = [];
  catalog = [];
  config = { ...baseConfig };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url === "/api/config" && !init?.method) return ok({ success: true, data: config });
    if (url === "/api/config" && init?.method === "PUT") return ok({ success: true });
    if (url.includes("/api/addons/catalog")) return ok({ success: true, features: catalog });
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, headers, json: () => Promise.resolve(null) });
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
const puts = () => calls.filter((c) => c.url === "/api/config" && c.method === "PUT");

describe("19.128 AE128 OpenSpec section exposes openspec.enabled", () => {
  it("polling rows unmount when Watch OpenSpec changes is off and return with their values; Save sends only enabled:false", async () => {
    config = { ...baseConfig, openspec: { enabled: true, pollIntervalSeconds: 30, maxConcurrentSpawns: 2, jitterSeconds: 5, changeDetection: "mtime" } };
    await open("/settings/openspec");
    const sw = await screen.findByRole("switch", { name: "Watch OpenSpec changes" });
    fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));
    expect((screen.getByRole("spinbutton", { name: "Check every" }) as HTMLInputElement).value).toBe("30");
    expect((screen.getByRole("spinbutton", { name: "Checks at the same time" }) as HTMLInputElement).value).toBe("2");
    fireEvent.click(sw);
    expect(screen.queryByRole("spinbutton", { name: "Check every" })).toBeNull();
    expect(screen.queryByRole("spinbutton", { name: "Checks at the same time" })).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Watch OpenSpec changes" }));
    fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));
    expect((screen.getByRole("spinbutton", { name: "Check every" }) as HTMLInputElement).value).toBe("30");
    expect((screen.getByRole("spinbutton", { name: "Checks at the same time" }) as HTMLInputElement).value).toBe("2");
    fireEvent.click(screen.getByRole("switch", { name: "Watch OpenSpec changes" }));
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    expect(puts()[0].body).toEqual({ openspec: { enabled: false } });
  });
});

describe("19.32 AE32 Library page holds global resources as tabs", () => {
  it("tabs Skills, Agents, Prompts, Terminal themes; rail has no Skills/Agents/Prompts/Themes/Skill Atlas item", async () => {
    await open("/settings/library");
    const tabs = await screen.findByRole("tablist", { name: "Library" });
    // The mock puts the count on each tab (`Skills 4`), so match the label prefix.
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent?.replace(/ \d+$/, ""))).toEqual(["Skills", "Agents", "Prompts", "Terminal themes"]);
    const rail = within(screen.getByTestId("settings-nav-rail"));
    for (const name of ["Skills", "Agents", "Prompts", "Themes", "Skill Atlas"]) {
      expect(rail.queryByRole("button", { name })).toBeNull();
    }
  });

  it("an old /settings/agents URL selects the Agents tab and keeps it canonical", async () => {
    await open("/settings/agents");
    await waitFor(() => expect(window.location.pathname).toBe("/settings/library/agents"));
    expect((await screen.findByTestId("settings-tab-agents")).getAttribute("aria-selected")).toBe("true");
  });

  it("Terminal themes tab says terminal themes do not change this dashboard", async () => {
    await open("/settings/library/themes");
    expect(screen.queryByTestId("library-themes-note")).toBeNull();
    await screen.findAllByRole("button", { name: /^About Terminal themes/ });
    for (const b of screen.getAllByRole("button", { name: /^About Terminal themes/ })) fireEvent.click(b);
    expect(screen.getAllByTestId("settings-help-tip").map((t) => t.textContent).join("|")).toMatch(/terminal, not this dashboard/);
  });
});

describe("19.124 AE124 Add-ons page tabs", () => {
  it("shows Installed, Browse and a 'Needs attention 6' tab in words, with no warning banner", async () => {
    issues.count = 6;
    catalog = [feature("plugin:cost", "Cost")];
    await open("/settings/add-ons");
    const tabs = await screen.findByRole("tablist", { name: "Add-ons" });
    const names = within(tabs).getAllByRole("tab").map((t) => t.textContent);
    expect(names).toEqual(["Installed", "Browse", "Needs attention6"]);
    expect(tabs.textContent).not.toContain("⚠");
    expect(within(tabs).queryByText(/problem/i)).toBeNull();
    expect(screen.queryByTestId("addons-problems-notice")).toBeNull();
    fireEvent.click(within(tabs).getByRole("tab", { name: "Needs attention6" }));
    expect(await screen.findByTestId("addons-issues-tab")).toBeTruthy();
  });

  it("AE17: Check for updates sits right of the Add-ons title, inside the header", async () => {
    await open("/settings/add-ons");
    const header = await screen.findByTestId("settings-page-header");
    const btn = await within(header).findByRole("button", { name: "Check for updates" });
    const title = within(header).getByRole("heading", { name: "Add-ons" });
    expect(title.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("19.46 AE46 Test fixtures are hidden unless turned on", () => {
  // Fixtures are recognised by their manifest (an id starting "fixture", or a "(fixture)"/"(test)" display
  // name), never by a hard-coded plugin id. See change: settings-plugin-page-placement-seam.
  const fixtures = () => [feature("plugin:demo", "Demo Plugin (fixture)"), feature("plugin:fixture-trusted-policy", "Fixture Trusted Policy"), feature("plugin:cost", "Cost")];
  it("off: not listed, the tab says how many are hidden; on: listed, stored only in localStorage", async () => {
    catalog = fixtures();
    await open("/settings/add-ons");
    await screen.findByTestId("addon-row-plugin:cost");
    expect(screen.queryByText("Demo Plugin (fixture)")).toBeNull();
    expect(screen.queryByText("Fixture Trusted Policy")).toBeNull();
    expect(screen.getByTestId("addons-fixtures-note").textContent).toBe(
      "2 test fixtures are hidden. Turn on System › Developer › Show test fixtures to list them.",
    );
    cleanup();

    window.localStorage.setItem("pi-dashboard:show-test-fixtures", "true");
    await open("/settings/add-ons");
    expect(await screen.findByText("Demo Plugin (fixture)")).toBeTruthy();
    expect(screen.getByText("Fixture Trusted Policy")).toBeTruthy();
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(puts()).toHaveLength(0);
  });
});
