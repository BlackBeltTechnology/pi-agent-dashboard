/**
 * Route resolution, page rendering, and nav-rail membership for the per-plugin
 * settings pages at `/settings/plugins/<id>`.
 *
 * Runs against real wouter + jsdom history (no route mock) so the two
 * consecutive optional segments of `/settings/:page?/:sub?` are exercised for
 * real, including the `replace`-redirect path that used to bounce a bookmarked
 * plugin page to General.
 *
 * Covers test-plan rows E1-E11.
 * See change: plugin-settings-pages.
 */
import { intentStore } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLUGIN_INTERNALS_KEY } from "../../lib/state/plugin-internals-pref.js";
import { SettingsPanel } from "../settings/SettingsPanel.js";

const { fetchAutoInitWorktreePref, setAutoInitWorktreePref } = vi.hoisted(() => ({
  fetchAutoInitWorktreePref: vi.fn(),
  setAutoInitWorktreePref: vi.fn(),
}));
vi.mock("../../lib/git/git-api.js", async () => {
  const actual =
    await vi.importActual<typeof import("../../lib/git/git-api.js")>("../../lib/git/git-api.js");
  return { ...actual, fetchAutoInitWorktreePref, setAutoInitWorktreePref };
});

vi.mock("../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({
    install: vi.fn(),
    remove: vi.fn(),
    update: vi.fn(),
    statusFor: () => "idle",
    messageFor: () => "",
  }),
}));

const mockConfig = {
  port: 8000,
  piPort: 9999,
  autoStart: true,
  autoShutdown: true,
  shutdownIdleSeconds: 300,
  spawnStrategy: "headless",
  tunnel: { enabled: true },
  devBuildOnReload: false,
  memoryLimits: {
    maxEventsPerSession: 200,
    maxStringFieldSize: 4000,
    maxWsBufferBytes: 4194304,
  },
};

interface RowOpts {
  id: string;
  displayName?: string;
  enabled?: boolean;
  loaded?: boolean;
  error?: string;
  claims?: boolean;
  dependsOn?: string[];
  /** settings-section nav hint + first-party flag (promote-model-budget-settings). */
  nav?: { group: string; label: string; description?: string; order?: number };
  firstParty?: boolean;
}

function pluginRow(o: RowOpts) {
  return {
    id: o.id,
    displayName: o.displayName ?? o.id,
    priority: 100,
    hasServer: false,
    hasBridge: false,
    hasClient: true,
    ...(o.firstParty === undefined ? {} : { firstParty: o.firstParty }),
    claims:
      o.claims === false
        ? []
        : [{ slot: "settings-section", component: "S", ...(o.nav ? { nav: o.nav } : {}) }],
    requires: null,
    ...(o.dependsOn ? { dependsOn: o.dependsOn } : {}),
    status: {
      id: o.id,
      displayName: o.displayName ?? o.id,
      enabled: o.enabled ?? true,
      loaded: o.loaded ?? true,
      claims: o.claims === false ? 0 : 1,
      missingRequirements: [],
      ...(o.error ? { error: o.error } : {}),
    },
  };
}

function mockFetch(rows: ReturnType<typeof pluginRow>[]) {
  return vi.fn().mockImplementation((url: string, options?: any) => {
    if (url === "/api/config" && !options?.method) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ success: true, data: mockConfig }),
      });
    }
    if (url.endsWith("/api/plugins")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ success: true, plugins: rows }),
      });
    }
    if (url.includes("/api/health")) {
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ ok: true, startedAt: "2025-01-01T00:00:00Z" }),
      });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  });
}

function setPath(path: string) {
  window.history.replaceState({}, "", path);
}

async function mount(path: string, rows: ReturnType<typeof pluginRow>[]) {
  setPath(path);
  vi.stubGlobal("fetch", mockFetch(rows));
  render(<SettingsPanel />);
  await screen.findByTestId("settings-nav-rail");
}

/** Per-test in-memory storage: `npm test` backs Node's `localStorage` with ONE
 * file shared by every parallel worker, so another file flipping the same key
 * races this one (seen with `show-plugin-internals`). */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal("localStorage", memoryStorage());
  // The Plugins rail subtree is collapsed by default; these tests assert on the
  // children, so pre-expand it (explicit user choice). See change: addons-hub-declutter.
  localStorage.setItem("dashboard:settings-plugins-expanded", "true");
  fetchAutoInitWorktreePref.mockResolvedValue(false);
  setAutoInitWorktreePref.mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  localStorage.removeItem("dashboard:settings-plugins-expanded");
  localStorage.removeItem(PLUGIN_INTERNALS_KEY);
  vi.unstubAllGlobals();
  intentStore.__resetForTests();
});

/** Simulate a server-broadcast settings-section intent for `pluginId`. */
function broadcastSettingsIntent(pluginId: string) {
  act(() => {
    intentStore.set(
      { pluginId, sessionId: null, slot: "settings-section" },
      { primitive: "ui:status-pill", props: { text: "from-intent" } },
    );
  });
}

describe("plugin settings routes", () => {
  // (test-plan #E1)
  it("resolves /settings/plugins/<id> to that plugin's page, with no redirect", async () => {
    await mount("/settings/plugins/budget", [pluginRow({ id: "budget", displayName: "Budget" })]);
    expect(await screen.findByTestId("plugin-settings-page-budget")).toBeTruthy();
    expect(screen.getByTestId("plugin-page-title").textContent).toBe("Budget");
    // The old single-segment pattern `replace`d a deep link to General.
    expect(window.location.pathname).toBe("/settings/plugins/budget");
  });

  // (test-plan #E2)
  it("resolves the bare /settings/plugins route to the activation index", async () => {
    await mount("/settings/plugins", [pluginRow({ id: "budget", displayName: "Budget" })]);
    expect(await screen.findByTestId("addons-tabs")).toBeTruthy();
    expect(screen.queryByTestId("plugin-settings-page-budget")).toBeNull();
    expect(screen.queryByTestId("plugin-not-found-notice")).toBeNull();
  });

  // (test-plan #E3) — plugin ids come from URLs users paste.
  it("falls back to the index with a notice for an unknown plugin id", async () => {
    await mount("/settings/plugins/not-installed", [pluginRow({ id: "budget" })]);
    expect(await screen.findByTestId("plugin-not-found-notice")).toBeTruthy();
    expect(screen.getByTestId("addons-tabs")).toBeTruthy();
    expect(window.location.pathname).toBe("/settings/plugins/not-installed");
  });

  // (test-plan #E4) — not an empty-bodied plugin page.
  it("falls back to the index for an installed plugin with no settings claim", async () => {
    await mount("/settings/plugins/demo", [pluginRow({ id: "demo", claims: false })]);
    expect(await screen.findByTestId("plugin-not-found-notice")).toBeTruthy();
    expect(screen.queryByTestId("plugin-settings-page-demo")).toBeNull();
  });

  // (test-plan #E5) — `:sub` is interpreted ONLY under `plugins`.
  it("ignores a trailing segment on a non-plugins page", async () => {
    await mount("/settings/server/anything", []);
    await waitFor(() => {
      expect(screen.getByTestId("settings-content").textContent).toContain("Web port");
    });
    expect(window.location.pathname).toBe("/settings/server/anything");
  });

  // (test-plan #E11) — PluginRow has no version/description/source/icon fields.
  it("renders chrome from the real field set with no undefined artifacts", async () => {
    // Slot claims are developer data: listed only with "Show plugin internals" on (#E28).
    localStorage.setItem(PLUGIN_INTERNALS_KEY, "true");
    await mount("/settings/plugins/flows", [
      pluginRow({ id: "flows", displayName: "Flows", dependsOn: ["budget"] }),
    ]);
    const chrome = await screen.findByTestId("plugin-page-chrome");
    expect(chrome.textContent).not.toContain("undefined");
    expect(chrome.textContent).not.toContain("NaN");
    expect(chrome.textContent).toContain("Flows");
    fireEvent.click(within(chrome).getByRole("button", { name: /^Details/ }));
    expect(chrome.textContent).toContain("flows");
    expect(within(chrome).getByTestId("plugin-page-depends-on").textContent).toContain("budget");
    expect(within(chrome).getByTestId("plugin-page-slots").textContent).toContain(
      "settings-section",
    );
  });

  // Design D1: the chrome is unconditional — a plugin body that renders nothing
  // still yields a full header.
  it("renders full chrome even when the plugin body renders nothing", async () => {
    await mount("/settings/plugins/budget", [pluginRow({ id: "budget", displayName: "Budget" })]);
    const chrome = await screen.findByTestId("plugin-page-chrome");
    expect(within(chrome).getByTestId("plugin-page-title")).toBeTruthy();
    expect(within(chrome).getByTestId("plugin-page-toggle-budget")).toBeTruthy();
  });

  // Design D6: chrome only, no body, plus a re-enable affordance.
  it("renders a disabled plugin's page as chrome + notice, never a body", async () => {
    await mount("/settings/plugins/subagents", [
      pluginRow({ id: "subagents", displayName: "Subagents", enabled: false }),
    ]);
    expect(await screen.findByTestId("plugin-page-chrome")).toBeTruthy();
    expect(screen.getByTestId("plugin-page-disabled-notice")).toBeTruthy();
    expect(screen.getByTestId("plugin-page-reenable-btn")).toBeTruthy();
  });
});

describe("plugin nav-rail membership", () => {
  // (test-plan #E8) — decision table over {enabled} × {claims}.
  it("lists exactly the enabled plugins that contribute settings", async () => {
    await mount("/settings/plugins", [
      pluginRow({ id: "yes-yes", displayName: "YesYes" }),
      pluginRow({ id: "yes-no", displayName: "YesNo", claims: false }),
      pluginRow({ id: "no-yes", displayName: "NoYes", enabled: false }),
      pluginRow({ id: "no-no", displayName: "NoNo", enabled: false, claims: false }),
    ]);
    const rail = screen.getByTestId("settings-nav-rail");
    await waitFor(() => {
      expect(within(rail).getByTestId("nav-plugin-yes-yes")).toBeTruthy();
    });
    expect(within(rail).queryByTestId("nav-plugin-yes-no")).toBeNull();
    expect(within(rail).queryByTestId("nav-plugin-no-yes")).toBeNull();
    expect(within(rail).queryByTestId("nav-plugin-no-no")).toBeNull();
  });

  // (test-plan #E9) — membership keys on `enabled`, NOT `loaded`: a failed
  // plugin is exactly when the user needs to reach its page.
  it("keeps an enabled-but-failed plugin in the rail, flagged", async () => {
    await mount("/settings/plugins", [
      pluginRow({
        id: "automation",
        displayName: "Automation",
        loaded: false,
        error: "Bridge path conflict",
      }),
    ]);
    const rail = screen.getByTestId("settings-nav-rail");
    await waitFor(() => {
      expect(within(rail).getByTestId("nav-plugin-automation")).toBeTruthy();
    });
    const dot = within(rail).getByTestId("nav-plugin-status-automation");
    expect(dot.className).toContain("--severity-error-fg"); // severity token (align-ui-contract-recipes), no raw accent fill
  });

  // (test-plan #E10)
  it("orders children alphabetically by display name", async () => {
    await mount("/settings/plugins", [
      pluginRow({ id: "budget", displayName: "Budget" }),
      pluginRow({ id: "automation", displayName: "Automation" }),
      pluginRow({ id: "flows", displayName: "Flows" }),
    ]);
    const rail = screen.getByTestId("settings-nav-rail");
    await waitFor(() => {
      expect(within(rail).getByTestId("nav-plugin-budget")).toBeTruthy();
    });
    const order = Array.from(rail.querySelectorAll("[data-testid^='nav-plugin-']"))
      .map((el) => el.getAttribute("data-testid"))
      .filter((id): id is string => !!id && !id.startsWith("nav-plugin-status-"));
    expect(order).toEqual(["nav-plugin-automation", "nav-plugin-budget", "nav-plugin-flows"]);
  });

  // Design D8a: exactly one active entry; the parent is active only on the index.
  it("marks the child active on a plugin page and the parent active on the index", async () => {
    await mount("/settings/plugins/budget", [pluginRow({ id: "budget", displayName: "Budget" })]);
    const rail = screen.getByTestId("settings-nav-rail");
    await waitFor(() => {
      expect(within(rail).getByTestId("nav-plugin-budget")).toBeTruthy();
    });
    const active = Array.from(rail.querySelectorAll("[aria-current='page']"));
    expect(active).toHaveLength(1);
    expect(active[0].getAttribute("data-testid")).toBe("nav-plugin-budget");
  });

  it("marks Add-ons active on the activation index (/settings/plugins redirects there)", async () => {
    await mount("/settings/plugins", [pluginRow({ id: "budget", displayName: "Budget" })]);
    const rail = screen.getByTestId("settings-nav-rail");
    await waitFor(() => {
      expect(within(rail).getByTestId("nav-plugin-budget")).toBeTruthy();
    });
    const active = Array.from(rail.querySelectorAll("[aria-current='page']"));
    expect(active).toHaveLength(1);
    expect(active[0].getAttribute("data-testid")).toBe("nav-add-ons");
    expect(active[0].textContent).toContain("Add-ons");
    expect(window.location.pathname).toBe("/settings/add-ons");
  });

  // (test-plan #X7) — a failing plugin list must not take Settings down.
  it("renders the rail without children when GET /api/plugins fails", async () => {
    setPath("/settings/general");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string, options?: any) => {
        if (url === "/api/config" && !options?.method) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ success: true, data: mockConfig }),
          });
        }
        if (url.endsWith("/api/plugins")) {
          return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve(null) });
        }
        return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
      }),
    );
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    expect(within(rail).getByRole("button", { name: /Add-ons/ })).toBeTruthy();
    expect(rail.querySelectorAll("[data-testid^='nav-plugin-']")).toHaveLength(0);
  });
});

// A plugin may contribute a settings section by INTENT BROADCAST alone, with no
// `settings-section` claim in its manifest — JSON-Schema descriptor
// contributions arrive this way. `PluginRow.claims` is built from the manifest
// only (`plugin-activation-routes.ts`), so a claims-only membership test would
// bounce such a plugin to the not-found notice and its intent would never reach
// the slot that renders it — silently dropping the contribution the flip was
// required to preserve (design D7).
describe("intent-only plugins are first-class", () => {
  it("gives an intent-only plugin a page instead of the not-found notice", async () => {
    await mount("/settings/plugins/intentional", [
      pluginRow({ id: "intentional", displayName: "Intentional", claims: false }),
    ]);
    // Without the intent it is correctly treated as settings-less.
    expect(await screen.findByTestId("plugin-not-found-notice")).toBeTruthy();

    broadcastSettingsIntent("intentional");

    await waitFor(() => {
      expect(screen.getByTestId("plugin-settings-page-intentional")).toBeTruthy();
    });
    expect(screen.queryByTestId("plugin-not-found-notice")).toBeNull();
  });

  it("lists an intent-only plugin in the nav rail", async () => {
    await mount("/settings/plugins", [
      pluginRow({ id: "intentional", displayName: "Intentional", claims: false }),
    ]);
    const rail = screen.getByTestId("settings-nav-rail");
    expect(within(rail).queryByTestId("nav-plugin-intentional")).toBeNull();

    broadcastSettingsIntent("intentional");

    await waitFor(() => {
      expect(within(rail).getByTestId("nav-plugin-intentional")).toBeTruthy();
    });
  });

  it("still hides a disabled intent-only plugin from the rail", async () => {
    await mount("/settings/plugins", [
      pluginRow({ id: "intentional", displayName: "Intentional", claims: false, enabled: false }),
    ]);
    broadcastSettingsIntent("intentional");
    const rail = screen.getByTestId("settings-nav-rail");
    await waitFor(() => {
      expect(screen.getByTestId("addons-tabs")).toBeTruthy();
    });
    expect(within(rail).queryByTestId("nav-plugin-intentional")).toBeNull();
  });
});

// Promoted plugin pages: Models entry, Plugins pointer row, disabled state.
// See change: promote-model-budget-settings (test-plan #F2, #F3, #X2).
describe("promoted plugin pages", () => {
  const budgetNav = { group: "models", label: "Model budget", description: "Pick which model answers each @role." };
  const budget = (o: Partial<RowOpts> = {}) =>
    pluginRow({ id: "budget", displayName: "Budget", nav: budgetNav, firstParty: true, ...o });

  it("F2: a promoted add-on is listed once, in Models, as the single active entry; never as an Add-on settings pointer", async () => {
    await mount("/settings/plugins/budget", [
      budget(),
      pluginRow({ id: "flows", displayName: "Flows" }),
      pluginRow({ id: "goal", displayName: "Goal" }),
    ]);
    const rail = screen.getByTestId("settings-nav-rail");
    await waitFor(() => expect(within(rail).getByTestId("nav-promoted-budget")).toBeTruthy());
    const order = Array.from(rail.querySelectorAll("[data-testid^='nav-plugin-flows'], [data-testid^='nav-plugin-goal']"))
      .map((el) => el.getAttribute("data-testid"))
      .filter((id) => id && !id.startsWith("nav-plugin-status-"));
    expect(order).toEqual(["nav-plugin-flows", "nav-plugin-goal"]);
    expect(within(rail).queryByTestId("nav-plugin-pointer-budget")).toBeNull();
    expect(within(rail).queryByTestId("nav-plugin-budget")).toBeNull();
    const models = within(rail).getByTestId("settings-nav-group-models");
    expect(within(models).getByTestId("nav-promoted-budget").textContent).toContain("Model budget");
    const active = Array.from(rail.querySelectorAll("[aria-current='page']"));
    expect(active).toHaveLength(1);
    expect(active[0].getAttribute("data-testid")).toBe("nav-promoted-budget");
    expect(active[0].textContent).toContain("Model budget");
    expect(window.location.pathname).toBe("/settings/plugins/budget");
  });

  it("F3: a disabled promoted plugin stays in Models (off), has no pointer, and renders no body", async () => {
    await mount("/settings/plugins/budget", [budget({ enabled: false })]);
    const rail = screen.getByTestId("settings-nav-rail");
    const entry = await within(rail).findByTestId("nav-promoted-budget");
    expect(within(entry).getByTestId("nav-promoted-off-budget")).toBeTruthy();
    expect(within(rail).queryByTestId("nav-plugin-pointer-budget")).toBeNull();
    expect(within(rail).queryByTestId("nav-plugin-budget")).toBeNull();
    expect(await screen.findByTestId("plugin-page-disabled-notice")).toBeTruthy();
    expect(screen.getByTestId("plugin-page-reenable-btn")).toBeTruthy();
    expect(screen.queryByTestId("plugin-page-body-budget")).toBeNull();
  });

  it("F8: a markup-looking nav label renders as literal text in the rail and title", async () => {
    await mount("/settings/plugins/budget", [budget({ nav: { group: "models", label: "<b>x</b>" } })]);
    const rail = screen.getByTestId("settings-nav-rail");
    const entry = await within(rail).findByTestId("nav-promoted-budget");
    expect(entry.textContent).toContain("<b>x</b>");
    expect(entry.querySelector("b")).toBeNull();
    expect((await screen.findByTestId("plugin-page-title")).textContent).toBe("<b>x</b>");
  });

  it("X2: a promoted plugin that is not installed does not appear; its URL falls back to the index", async () => {
    await mount("/settings/plugins/budget", [pluginRow({ id: "flows", displayName: "Flows" })]);
    expect(await screen.findByTestId("plugin-not-found-notice")).toBeTruthy();
    expect(screen.getByTestId("addons-tabs")).toBeTruthy();
    const rail = screen.getByTestId("settings-nav-rail");
    const models = within(rail).getByTestId("settings-nav-group-models");
    expect(Array.from(models.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim().replace(/Not set.*$/, ""))).toEqual([
      "Providers",
      "Default model & roles",
      "Model proxy",
    ]);
  });
});
