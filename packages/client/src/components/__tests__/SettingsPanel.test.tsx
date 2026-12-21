import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetAddonIssuesStore } from "../../lib/addons/addon-issues-store.js";
import {
  ModelConfigProvider,
  type ModelConfigValue,
} from "../../lib/state/ModelConfigContext.js";
import { notificationStack, type StackEntryInput } from "../../lib/state/notification-stack.js";
import { PackageRunBannerHost } from "../packages/PackageRunBannerHost.js";
import { NotificationStackHost } from "../primitives/NotificationStackHost.js";
import { SettingsPanel } from "../settings/SettingsPanel.js";
import {
  aliasMapFromRows,
  installBrowserAliasProvider,
  installNoAliasProvider,
} from "../../../../dashboard-plugin-runtime/src/test-support/alias-browser.js";

// Worktree auto-init preference is fetched/persisted through git-api, not
// /api/config. Mock those so the Sessions-tab toggle drives them.
// See change: auto-init-worktree-on-spawn.
const { fetchAutoInitWorktreePref, setAutoInitWorktreePref } = vi.hoisted(() => ({
  fetchAutoInitWorktreePref: vi.fn(),
  setAutoInitWorktreePref: vi.fn(),
}));
vi.mock("../../lib/git/git-api.js", async () => {
  const actual = await vi.importActual<typeof import("../../lib/git/git-api.js")>("../../lib/git/git-api.js");
  return { ...actual, fetchAutoInitWorktreePref, setAutoInitWorktreePref };
});

// Dual-URL routing is exercised against real wouter + jsdom history (no mock)
// so route-param / ?tab= resolution and the replace-redirects run for real.
// See change: reorganize-settings-into-pages.
function setPath(path: string) {
  window.history.replaceState({}, "", path);
}

// The last page used is remembered in this browser's localStorage: never let one test open the next.
beforeEach(() => window.localStorage.clear());

// Mock model-proxy-api (called by ModelProxySection when proxy is enabled)
vi.mock("../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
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

function mockFetchConfig(configOverrides?: any) {
  const cfg = configOverrides ? { ...mockConfig, ...configOverrides } : mockConfig;
  return vi.fn().mockImplementation((url: string, options?: any) => {
    if (url === "/api/config" && !options?.method) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: cfg }) });
    }
    if (url === "/api/providers") {
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    }
    // PUT /api/config
    if (url === "/api/config" && options?.method === "PUT") {
      return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  });
}

// Click a left-nav page item by its visible label. Scoped to the rail: the
// Save Bar also renders a button per dirty page, with the same label.
// See change: plugin-settings-pages.
function gotoPage(name: string) {
  const rail = screen.getByTestId("settings-nav-rail");
  fireEvent.click(within(rail).getByRole("button", { name }));
}

describe("SettingsPanel", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    // Safe defaults so the Sessions-tab WorktreeAutoInitToggle never throws
    // when other tests navigate there.
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/general");
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the left-nav rail with grouped pages and opens General's successor, Appearance", async () => {
    global.fetch = mockFetchConfig();

    render(<SettingsPanel />);

    await waitFor(() => {
      expect(screen.getByText("Settings")).toBeTruthy();
      expect(screen.getByTestId("settings-nav-rail")).toBeTruthy();
      // Nav items (one per page).
      expect(screen.getByRole("button", { name: "Appearance" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Sessions" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Other dashboards" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Overview" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "OpenSpec" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Developer" })).toBeTruthy();
      // Appearance page content: Interface section, default selection.
      expect(screen.getByTestId("appearance-theme-section")).toBeTruthy();
    });
  });

  // Back arrow returns to the launching route via onBack (App's goBack), not a
  // hardcoded navigate("/"). See change: fix-settings-back-to-launching-route.
  it("back arrow invokes onBack when not dirty", async () => {
    global.fetch = mockFetchConfig();
    const onBack = vi.fn();

    render(<SettingsPanel onBack={onBack} />);

    await waitFor(() => expect(screen.getByTitle("Back")).toBeTruthy());
    fireEvent.click(screen.getByTitle("Back"));
    expect(onBack).toHaveBeenCalledOnce();
  });

  it("keeps header and nav rail outside the scroll container", async () => {
    global.fetch = mockFetchConfig();

    render(<SettingsPanel />);

    await waitFor(() => screen.getByText("Settings"));

    const header = screen.getByTestId("settings-header");
    const navRail = screen.getByTestId("settings-nav-rail");
    const content = screen.getByTestId("settings-content");

    expect(content.contains(header)).toBe(false);
    expect(content.contains(navRail)).toBe(false);
  });

  // settings-fixes-r2 D11 (E39): one baseline for the title and the breadcrumb, 6px both sides of every ›.
  it("E39: h1 and breadcrumb share one items-baseline gap-1.5 group; the nav is gap-1.5 too", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/secrets");
    render(<SettingsPanel />);
    const crumb = await screen.findByTestId("settings-breadcrumb");
    const h1 = within(screen.getByTestId("settings-header")).getByRole("heading", { level: 1 });
    expect(h1.parentElement).toBe(crumb.parentElement);
    const group = h1.parentElement as HTMLElement;
    expect(group.className).toContain("items-baseline");
    expect(group.className).toContain("gap-1.5");
    expect(crumb.className).toContain("gap-1.5");
    expect(crumb.className).toContain("items-baseline");
  });

  // settings-fixes-r2 D12 (E40): themed thin scrollbars on every Settings scroller.
  it("E40: the Settings rail and the page scroller carry settings-scroll", async () => {
    global.fetch = mockFetchConfig();
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    expect(rail.className).toContain("settings-scroll");
    const pane = screen.getByTestId("settings-content").querySelector(".overflow-y-auto");
    expect(pane?.className).toContain("settings-scroll");
  });

  it("marks the active page with aria-current and switches content + URL", async () => {
    global.fetch = mockFetchConfig();

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    expect(screen.getByRole("button", { name: "Appearance" }).getAttribute("aria-current")).toBe("page");

    // Switch to Server page.
    gotoPage("Server");
    await waitFor(() => {
      expect(screen.getByText("Web port")).toBeTruthy();
      expect(window.location.pathname).toBe("/settings/server");
      expect(screen.getByRole("button", { name: "Server" }).getAttribute("aria-current")).toBe("page");
    });
  });

  it("redirects bare /settings to the last page used, Providers on a first open", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings");

    render(<SettingsPanel />);

    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/providers");
      expect(screen.getByTestId("add-provider-button")).toBeTruthy();
    });
  });

  it("renders a canonical page URL directly", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/remote-access");

    render(<SettingsPanel />);

    await waitFor(() => {
      expect(screen.getByTestId("remote-strip")).toBeTruthy();
      expect(window.location.pathname).toBe("/settings/remote-access");
    });
  });

  it("replace-upgrades legacy ?tab=<id> to the canonical path", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings?tab=security");

    render(<SettingsPanel />);

    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/security-overview");
      expect(window.location.search).toBe("");
      expect(screen.getByText("Effective posture")).toBeTruthy();
    });
  });

  it("aliases legacy ?tab=advanced → developer and ?tab=servers → other-dashboards", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings?tab=advanced");

    const { unmount } = render(<SettingsPanel />);
    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/developer");
      expect(screen.getByText("Rebuild when pi reloads")).toBeTruthy();
    });
    unmount();
    cleanup();

    const configFetch = mockFetchConfig();
    global.fetch = vi.fn().mockImplementation((url: string, init?: any) =>
      url === "/api/known-servers"
        ? Promise.resolve({ ok: true, status: 200, headers: { get: () => "application/json" }, json: () => Promise.resolve({ success: true, data: [], canManage: true }) })
        : configFetch(url, init));
    setPath("/settings?tab=servers");
    render(<SettingsPanel />);
    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/other-dashboards");
      // one merged list of known dashboards (group-servers-by-identity): no separate Known Servers / Network Discovery
      expect(screen.getByRole("heading", { level: 3, name: /^Known dashboards/ })).toBeTruthy();
      expect(screen.queryByText("Known Servers")).toBeNull();
      expect(screen.queryByText("Network Discovery")).toBeNull();
    });
  });

  it("falls back to the last page used for an unknown page id (Providers when none)", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/bogus");

    render(<SettingsPanel />);

    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/providers");
      expect(screen.getByTestId("add-provider-button")).toBeTruthy();
    });
  });

  // See change: addons-hub-declutter (test-plan E5, E6)
  it("E5: /settings/add-ons renders the Add-ons page as the canonical URL", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/add-ons");

    render(<SettingsPanel />);

    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/add-ons");
      expect(screen.getByRole("button", { name: "Add-ons" }).getAttribute("aria-current")).toBe("page");
    });
  });

  it.each(["/settings/packages", "/settings?tab=packages"])(
    "E5: legacy %s replace-redirects to /settings/add-ons without a new history entry",
    async (legacy) => {
      global.fetch = mockFetchConfig();
      setPath(legacy);
      const lengthBefore = window.history.length;

      render(<SettingsPanel />);

      await waitFor(() => {
        expect(window.location.pathname).toBe("/settings/add-ons");
        expect(window.location.search).toBe("");
        expect(screen.getByRole("button", { name: "Add-ons" }).getAttribute("aria-current")).toBe("page");
      });
      expect(window.history.length).toBe(lengthBefore);
    },
  );

  it.each(["/settings/package", "/settings/add-on"])("E6: near-miss %s still falls back to the last page used", async (bad) => {
    global.fetch = mockFetchConfig();
    setPath(bad);

    render(<SettingsPanel />);

    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/providers");
    });
  });

  it("renders the shell with a skeleton while the config loads, never a 'Loading settings...' line", async () => {
    global.fetch = vi.fn().mockReturnValue(new Promise(() => {})); // never resolves
    render(<SettingsPanel />);
    expect(await screen.findByTestId("settings-nav-rail")).toBeTruthy();
    expect(screen.getByTestId("settings-page-skeleton")).toBeTruthy();
    expect(screen.queryByText("Loading settings...")).toBeNull();
  });

  it("renders each section on exactly one page (dedup)", async () => {
    global.fetch = mockFetchConfig();

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    // Memory Limits lives on Server only.
    gotoPage("Server");
    await waitFor(() => screen.getByText("Session memory limits"));
    expect(screen.queryByText("Rebuild when pi reloads")).toBeNull();

    // Dev Build on Reload lives on Developer only; Memory Limits is gone there.
    gotoPage("Developer");
    await waitFor(() => screen.getByText("Rebuild when pi reloads"));
    expect(screen.queryByText("Session memory limits")).toBeNull();
  });

  it("saves changes made across multiple pages in a single operation", async () => {
    let savedBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        savedBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    // Change port on the Server page.
    gotoPage("Server");
    await waitFor(() => screen.getByText("Web port"));
    const portInput = screen.getByDisplayValue("8000");
    fireEvent.change(portInput, { target: { value: "9000" } });

    // Change a memory limit (also Server page) and navigate away/back to prove
    // the draft survives page changes.
    fireEvent.click(screen.getByRole("button", { name: /Session memory limits/ }));
    const maxEventsInput = screen.getByDisplayValue("200");
    fireEvent.change(maxEventsInput, { target: { value: "500" } });

    gotoPage("Sessions");
    await waitFor(() => expect(window.location.pathname).toBe("/settings/sessions"));
    gotoPage("Server");
    await waitFor(() => screen.getByText("Web port"));
    // Edits preserved after navigating between pages.
    expect(screen.getByDisplayValue("9000")).toBeTruthy();

    fireEvent.click(screen.getAllByTestId("save-btn")[0]);

    await waitFor(() => {
      expect(savedBody).toBeTruthy();
      expect(savedBody.port).toBe(9000);
      expect(savedBody.memoryLimits?.maxEventsPerSession).toBe(500);
    });
  });

  it("hides the Save Bar (no Save button) when there are no changes", async () => {
    global.fetch = mockFetchConfig();

    render(<SettingsPanel />);

    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    // Dirty-gated friction: nothing to save → no bar, no Save button.
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(screen.queryByTestId("save-btn")).toBeNull();
  });

  it("displays bypass URLs from auth config on the Security page", async () => {
    const configWithAuth = {
      ...mockConfig,
      auth: {
        secret: "***",
        providers: { github: { clientId: "id1", clientSecret: "***" } },
        allowedUsers: ["user@example.com"],
        bypassUrls: ["/webhooks/", "/metrics"],
      },
    };
    global.fetch = mockFetchConfig(configWithAuth);
    setPath("/settings/security-overview");

    render(<SettingsPanel />);

    await waitFor(() => screen.getByTestId("who-can-reach"));
    fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));

    // The Overview › Advanced list editor replaced the textarea: one row per path.
    const editor = screen.getByTestId("bypass-urls-editor");
    expect(Array.from(editor.querySelectorAll("code")).map((c) => c.textContent)).toEqual(["/webhooks/", "/metrics"]);
  });

  it("includes bypassUrls in the save payload when changed on the Security page", async () => {
    const configWithAuth = {
      ...mockConfig,
      auth: {
        secret: "***",
        providers: { github: { clientId: "id1", clientSecret: "***" } },
        bypassUrls: ["/webhooks/"],
      },
    };
    let savedBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        savedBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: configWithAuth }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/security-overview");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("who-can-reach"));
    fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));

    fireEvent.click(screen.getByRole("button", { name: "Add path" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paths that skip sign-in" }), { target: { value: "/public" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);

    await waitFor(() => {
      expect(savedBody?.auth?.bypassUrls).toEqual(["/webhooks/", "/public"]);
    });
  });

  // The Remote access Devices section holds the pairing card itself (task 13.3; replaces the "route to Gateway" link;
  // settings-hotfix 9.11): the "Pair a device" section is there and nothing offers a one-click approve.
  it("Devices holds the Pair a device card and no one-click approve control", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/remote-access");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("pair-a-device"));

    expect(screen.queryByTestId("security-pair-link")).toBeNull();
    expect(screen.queryByTestId("pairing-approve-btn")).toBeNull();
    expect(screen.queryByTestId("gateway-pair-approve-btn")).toBeNull();
  });

  // F4 (collapse-pairing-into-gateway): paired-device management STAYS on
  // Security — rows with label, last-seen, and an enabled Revoke control.
  it("Security still lists paired devices with working Revoke controls", async () => {
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/paired-devices") {
        return Promise.resolve({
          ok: true,
          headers: { get: () => "application/json" },
          json: () =>
            Promise.resolve({
              success: true,
              data: [
                { id: "d1", label: "iPhone", createdAt: "2026-01-01", lastSeen: "2026-08-19" },
                { id: "d2", label: "MacBook", createdAt: "2026-02-01", lastSeen: null },
              ],
            }),
        });
      }
      // Operator viewer: the operator-only revoked list answers (device-key-mutual-check).
      if (url === "/api/paired-devices/revoked") {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: { get: () => "application/json" },
          json: () => Promise.resolve({ success: true, data: [] }),
        });
      }
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/remote-access");

    render(<SettingsPanel />);

    await waitFor(() => screen.getByText("iPhone"));
    expect(screen.getByText("MacBook")).toBeDefined();
    // Redesign: each row has a ⋮ menu whose Unpair opens a confirm.
    const revokeButtons = screen.getAllByRole("button", { name: /More actions for/ });
    expect(revokeButtons.length).toBe(2);
    expect(screen.getAllByText(/last seen/i).length).toBe(2);
    revokeButtons.forEach((b) => expect((b as HTMLButtonElement).disabled).toBe(false));
  });

  it("shows restart-required message when port changes", async () => {
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        return Promise.resolve({
          json: () => Promise.resolve({ success: true, restartRequired: true }),
        });
      }
      if (url === "/api/config") {
        return Promise.resolve({
          json: () => Promise.resolve({ success: true, data: mockConfig }),
        });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/server");

    render(<SettingsPanel />);

    await waitFor(() => screen.getByText("Web port"));

    const portInput = screen.getByDisplayValue("8000");
    fireEvent.change(portInput, { target: { value: "9000" } });
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);

    await waitFor(() => {
      expect(screen.getByTestId("settings-saved-restart").textContent).toMatch(/restart/i);
    });
  });

  it("includes modelProxy in the save payload when changed on the Providers page", async () => {
    const configWithModelProxy = {
      ...mockConfig,
      modelProxy: { enabled: true, defaultModel: "openai/gpt-4o" },
    };
    let savedBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        savedBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: configWithModelProxy }) });
      }
      if (url === "/api/providers") {
        return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
      }
      if (url === "/api/provider-auth/status") {
        return Promise.resolve({ json: () => Promise.resolve([]) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/model-proxy");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("proxy-toggle"));
    // The override lives under Advanced (collapsed by default).
    fireEvent.click(within(screen.getByTestId("model-proxy-card")).getByRole("button", { name: /Advanced/ }));

    const input = screen.getByTestId("default-model-input");
    fireEvent.change(input, { target: { value: "anthropic/claude-3-5-sonnet" } });

    fireEvent.click(screen.getAllByTestId("save-btn")[0]);

    await waitFor(() => {
      expect(savedBody).toBeTruthy();
      expect(savedBody.modelProxy.defaultModel).toBe("anthropic/claude-3-5-sonnet");
      expect(savedBody.modelProxy.enabled).toBe(true);
    });
  });

  it("adds a preferred model via ModelSelector and persists modelProxy.preferredModels on Save", async () => {
    const configWithModelProxy = {
      ...mockConfig,
      modelProxy: { enabled: true },
    };
    let savedBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        savedBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: configWithModelProxy }) });
      }
      if (url === "/api/provider-auth/status") {
        return Promise.resolve({ json: () => Promise.resolve([]) });
      }
      // Proxy editors are sourced from the CATALOGUE alone, never from a
      // session's models_list. See change: settings-default-model-without-session.
      if (url === "/api/models") {
        return Promise.resolve({
          ok: true, status: 200, statusText: "",
          headers: { get: () => "application/json" },
          json: () => Promise.resolve({ object: "list", data: [{ id: "openai/gpt-4o", provider: "openai" }] }),
        });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/model-proxy");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("preferred-models-editor"));

    // Open the "Add model" selector and pick the one available model.
    // The TRIGGER stays inside the editor, but the open panel is portaled to
    // the layer root — its rows are only reachable from `screen`. Exactly one
    // dropdown is open at a time, so the query is unambiguous.
    // See change: fix-composer-popover-layering.
    const editor = screen.getByTestId("preferred-models-editor");
    fireEvent.click(within(editor).getByTestId("model-selector-button"));
    await waitFor(() => screen.getByTestId("model-row"));
    fireEvent.click(screen.getByTestId("model-row"));

    fireEvent.click(screen.getAllByTestId("save-btn")[0]);

    await waitFor(() => {
      expect(savedBody).toBeTruthy();
      expect(savedBody.modelProxy.preferredModels).toEqual(["openai/gpt-4o"]);
    });
  });

  it("adds a model alias and persists modelProxy.modelAliases on Save", async () => {
    const configWithModelProxy = {
      ...mockConfig,
      modelProxy: { enabled: true },
    };
    let savedBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        savedBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: configWithModelProxy }) });
      }
      if (url === "/api/provider-auth/status") {
        return Promise.resolve({ json: () => Promise.resolve([]) });
      }
      if (url === "/api/models") {
        return Promise.resolve({
          ok: true, status: 200, statusText: "",
          headers: { get: () => "application/json" },
          json: () => Promise.resolve({ object: "list", data: [{ id: "anthropic/claude-3-5-sonnet", provider: "anthropic" }] }),
        });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/model-proxy");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("model-aliases-editor"));

    const editor = screen.getByTestId("model-aliases-editor");
    fireEvent.click(within(editor).getByTestId("add-alias-button"));
    fireEvent.change(within(editor).getByTestId("alias-key-0"), { target: { value: "claude" } });
    // Pick the alias target from the ModelSelector (panel is portaled — rows
    // resolve from `screen`). See change: fix-composer-popover-layering.
    fireEvent.click(within(editor).getByTestId("model-selector-button"));
    await waitFor(() => screen.getByTestId("model-row"));
    fireEvent.click(screen.getByTestId("model-row"));

    fireEvent.click(screen.getAllByTestId("save-btn")[0]);

    await waitFor(() => {
      expect(savedBody).toBeTruthy();
      expect(savedBody.modelProxy.modelAliases).toEqual({ claude: "anthropic/claude-3-5-sonnet" });
    });
  });

  it("F8: a custom-endpoint write never opens the Save Bar and survives Discard", async () => {
    // The Providers page keeps its Save-bar attribution for OTHER sources
    // (modelProxy), but provider credentials/endpoints are written at the
    // point of edit and are NOT a draft source. See change:
    // redesign-providers-settings-page (settings-panel spec, F8).
    let patchCalls = 0;
    const stored: Record<string, any> = {};
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      if (url.includes("/api/providers") && options?.method === "PATCH") {
        patchCalls += 1;
        // Model the server: the entry is persisted before the response.
        const name = decodeURIComponent(url.split("/api/providers/")[1]);
        const body = JSON.parse(options.body);
        stored[name] = { baseUrl: body.baseUrl, apiKey: body.apiKey, api: body.api };
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
      }
      if (url.includes("/api/providers")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, providers: stored, health: {} }) });
      }
      if (url.includes("/api/provider-auth/status")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      }
      if (url.includes("/api/provider-auth/catalogue-ready")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ready: true }) });
      }
      if (url.includes("/api/models")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ status: "ok", models: [] }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/providers");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("add-provider-button"));

    // Add a custom endpoint through the dialog.
    fireEvent.click(screen.getByTestId("add-provider-button"));
    fireEvent.click(await screen.findByText(/custom endpoint/i));
    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: "local-vllm" } });
    fireEvent.change(screen.getByLabelText(/base url/i), { target: { value: "http://localhost:8000/v1" } });
    fireEvent.change(screen.getByLabelText(/api key/i), { target: { value: "sk-x" } });
    fireEvent.click(screen.getByTestId("dialog-submit"));

    // The write committed on its own action: the row renders and NO Save Bar
    // appeared.
    await waitFor(() => expect(screen.getByText("local-vllm")).toBeTruthy());
    expect(patchCalls).toBe(1);
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();

    // An unrelated dirty field opens the Save Bar; Discard must NOT revert the
    // already-written provider state (no re-issue, row stays).
    setPath("/settings/general");
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    fireEvent.change(screen.getByRole("textbox", { name: "App name" }), {
      target: { value: "renamed" },
    });
    await waitFor(() => screen.getByTestId("settings-save-bar"));
    fireEvent.click(screen.getByTestId("discard-btn"));
    await waitFor(() => expect(screen.queryByTestId("settings-save-bar")).toBeNull());

    setPath("/settings/providers");
    await waitFor(() => expect(screen.getByText("local-vllm")).toBeTruthy());
    expect(patchCalls).toBe(1);
  });

  it("does NOT include modelProxy in the save payload when unchanged", async () => {
    const configWithModelProxy = {
      ...mockConfig,
      modelProxy: { enabled: true },
    };
    let putCalled = false;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        putCalled = true;
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: configWithModelProxy }) });
      }
      if (url === "/api/providers") {
        return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });

    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    // Nothing changed → no Save Bar appears and no PUT can fire.
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(putCalled).toBe(false);
  });

  it("buffers 'Run setup script automatically' and persists it only on Save", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/sessions");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Run setup script automatically"));

    const row = screen.getByTestId("auto-init");
    // race: the label renders from the DEFAULTS, before the fetched config
    // baseline is committed. A click landing in that window is diffed against
    // an unset baseline, so no Save Bar appears and `save-btn` never shows.
    // The rendered switch cannot distinguish the two states (default and
    // fetched value are both `false`), so flush the resolved fetch's effects
    // instead of polling the DOM, then assert the baseline-backed OFF state.
    await act(async () => {});
    expect(within(row).getByRole("switch").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(row).getByRole("switch"));

    // Buffered — not persisted on toggle.
    expect(setAutoInitWorktreePref).not.toHaveBeenCalled();

    // Save Bar appears; saving commits the buffered preference.
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => {
      expect(setAutoInitWorktreePref).toHaveBeenCalledWith(true);
    });
  });

  it("Save Bar appears on first edit and Discard reverts to baseline", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/server");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Web port"));
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();

    fireEvent.change(screen.getByDisplayValue("8000"), { target: { value: "9000" } });

    await waitFor(() => screen.getByTestId("settings-save-bar"));
    expect(screen.getByTestId("save-btn")).toBeTruthy();
    expect(screen.getByTestId("discard-btn")).toBeTruthy();

    fireEvent.click(screen.getByTestId("discard-btn"));
    await waitFor(() => expect(screen.queryByTestId("settings-save-bar")).toBeNull());
    expect(screen.getByDisplayValue("8000")).toBeTruthy();
  });

  it("shows a per-page dirty dot for the page with unsaved edits", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/server");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Web port"));
    expect(screen.queryByTestId("nav-dirty-server")).toBeNull();

    fireEvent.change(screen.getByDisplayValue("8000"), { target: { value: "9000" } });
    await waitFor(() => screen.getByTestId("nav-dirty-server"));
  });

  it("prompts before leaving while dirty; Cancel keeps editing", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/server");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Web port"));
    fireEvent.change(screen.getByDisplayValue("8000"), { target: { value: "9000" } });
    await waitFor(() => screen.getByTestId("settings-save-bar"));

    // Header Back is the first button in the header.
    const back = within(screen.getByTestId("settings-header")).getAllByRole("button")[0];
    fireEvent.click(back);

    await waitFor(() => screen.getByTestId("unsaved-changes-dialog"));
    fireEvent.click(screen.getByTestId("unsaved-cancel"));
    await waitFor(() => expect(screen.queryByTestId("unsaved-changes-dialog")).toBeNull());
    // Still dirty — edits preserved.
    expect(screen.getByTestId("settings-save-bar")).toBeTruthy();
  });
});

// Default thinking level control paired with the Default Model (Sessions page).
// See change: add-default-thinking-level.
describe("SettingsPanel default thinking level", () => {
  const MODELS = [
    { provider: "openai", id: "gpt-4o", supportedThinkingLevels: ["off", "medium", "high", "xhigh"] },
    { provider: "anthropic", id: "claude", supportedThinkingLevels: ["off", "low", "medium"] },
  ];

  // settings-hotfix: the level now lives in the Default model selector's popover (portaled to the
  // layer root, so it resolves from `screen`); there is no separate Thinking level control.
  function openThinkingDropdown() {
    fireEvent.click(screen.getByTestId("model-selector-button"));
    return screen.getByTestId("model-level-group");
  }
  const levelLabels = (group: HTMLElement) => Array.from(group.querySelectorAll("[data-level]")).map((b) => b.getAttribute("data-level"));

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/default-model");
  });
  afterEach(() => {
    cleanup();
    installNoAliasProvider(false);
  });

  // F1: control renders inside the Default Model callout when a model is selected.
  it("shows the level on the Default Model selector and renders no separate Thinking level row", async () => {
    global.fetch = mockFetchConfig({ defaultModel: "openai/gpt-4o" });
    render(<SettingsPanel availableModels={MODELS} />);
    await waitFor(() => screen.getByTestId("default-model"));
    expect(screen.getByTestId("model-chip-level").textContent).toContain("off");
    expect(screen.queryByTestId("thinking-level-selector")).toBeNull();
    expect(screen.queryByTestId("thinking")).toBeNull();
  });

  // F2: levels filter to the selected model's supported levels.
  it("filters selectable levels to the selected model", async () => {
    global.fetch = mockFetchConfig({ defaultModel: "anthropic/claude" });
    render(<SettingsPanel availableModels={MODELS} />);
    await waitFor(() => screen.getByTestId("default-model"));
    const dropdown = openThinkingDropdown();
    expect(levelLabels(dropdown)).toEqual(["off", "low", "medium"]);
  });

  // F3: levels re-derive when the Default Model changes.
  it("re-derives selectable levels when the Default Model changes", async () => {
    global.fetch = mockFetchConfig({ defaultModel: "openai/gpt-4o" });
    render(<SettingsPanel availableModels={MODELS} />);
    await waitFor(() => screen.getByTestId("default-model"));

    // Model A (gpt-4o) offers xhigh.
    let dropdown = openThinkingDropdown();
    expect(levelLabels(dropdown)).toContain("xhigh");

    // Switch the Default Model to claude (no xhigh) in the same popover.
    const rows = screen.getAllByTestId("model-row");
    const claudeRow = rows.find((r) => r.textContent?.includes("claude"))!;
    fireEvent.click(claudeRow);

    dropdown = openThinkingDropdown();
    const labels = levelLabels(dropdown);
    expect(labels).not.toContain("xhigh");
    expect(labels).toEqual(["off", "low", "medium"]);
  });

  // F4: locked to off when no model — persists nothing.
  it("locks to off and persists nothing when no Default Model is selected", async () => {
    let putBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        putBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: { ...mockConfig, defaultModel: "" } }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    render(<SettingsPanel availableModels={MODELS} />);
    await waitFor(() => screen.getByTestId("default-model"));

    const dropdown = openThinkingDropdown();
    expect(levelLabels(dropdown)).toEqual(["off"]);

    // Clicking the locked `off` is a persistence no-op — no Save Bar appears.
    fireEvent.click(dropdown.querySelector("[data-level]")!);
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(putBody).toBeUndefined();
  });

  // F5: selecting a supported level persists it in the PUT partial.
  it("includes defaultThinkingLevel in the save payload when a level is selected", async () => {
    let putBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        putBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: { ...mockConfig, defaultModel: "openai/gpt-4o" } }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    render(<SettingsPanel availableModels={MODELS} />);
    await waitFor(() => screen.getByTestId("default-model"));

    const dropdown = openThinkingDropdown();
    fireEvent.click(dropdown.querySelector("[data-level='high']")!);

    await waitFor(() => screen.getByTestId("save-btn"));
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);

    await waitFor(() => {
      expect(putBody).toBeTruthy();
      expect(putBody.defaultThinkingLevel).toBe("high");
    });
  });
});

// Resources nav group (global-scope per-type card pages).
// See change: resources-card-tabs.
// The Resources group is retired: skills, agents, prompts and themes are tabs of Extend › Library.
describe("SettingsPanel Library page (resources)", () => {
  const piResourcesData = {
    local: { extensions: [], skills: [], prompts: [], agents: [] },
    global: {
      extensions: [],
      skills: [{ name: "a11y", description: "Accessibility.", filePath: "/g/.pi/agent/skills/a11y.md", type: "skill", enabled: true }],
      prompts: [],
      agents: [{ name: "doc-writer", description: "Docs.", filePath: "/g/.pi/agent/agents/doc-writer.md", type: "agent", enabled: true, model: "haiku", tools: "write" }],
    },
    packages: [],
  };

  function mockFetchWithResources() {
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url.startsWith("/api/pi-resources")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: piResourcesData }) });
      }
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/general");
  });
  afterEach(() => cleanup());

  it("lists no Resources group; Library holds the per-type pages as tabs", async () => {
    global.fetch = mockFetchWithResources();
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("settings-nav-rail"));
    const rail = screen.getByTestId("settings-nav-rail");
    expect(rail.textContent).not.toContain("Resources");
    for (const label of ["Skills", "Agents", "Extensions", "Prompts", "Themes"]) {
      expect(within(rail).queryByRole("button", { name: label })).toBeNull();
    }
    expect(within(rail).getByRole("button", { name: "Library" })).toBeTruthy();
    fireEvent.click(within(rail).getByRole("button", { name: "Library" }));
    await waitFor(() => screen.getByTestId("settings-page-tabs"));
    // Tab labels carry their counts now (mock `settings-library`).
    await waitFor(() =>
      expect(within(screen.getByTestId("settings-page-tabs")).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Skills 1", "Agents 1", "Prompts 0", "Terminal themes 0"]),
    );
  });

  it("renders global agent rows with no scope filter and a global pill", async () => {
    global.fetch = mockFetchWithResources();
    setPath("/settings/agents");
    render(<SettingsPanel />);
    await waitFor(() => expect(window.location.pathname).toBe("/settings/library/agents"));
    await waitFor(() => screen.getByTestId("resource-card-grid"));
    expect(screen.getByTestId("resource-card-grid").getAttribute("data-type")).toBe("agent");
    // The Library page is a row list now (mock `settings-library`), not a card grid.
    expect(screen.getByTestId("resource-list")).toBeTruthy();
    const rows = screen.getAllByTestId("resource-row");
    expect(rows.length).toBe(1);
    expect(rows[0].getAttribute("data-type")).toBe("agent");
    expect(rows[0].textContent).toContain("doc-writer");
    expect(screen.queryByTestId("resource-scope-filter")).toBeNull();
    expect(screen.getByTestId("resource-global-pill")).toBeTruthy();
  });

  it("falls back to the last page used for an unknown page id (registry gate)", async () => {
    global.fetch = mockFetchWithResources();
    setPath("/settings/bogus-xyz");
    render(<SettingsPanel />);
    await waitFor(() => {
      expect(window.location.pathname).toBe("/settings/providers");
      expect(screen.getByTestId("add-provider-button")).toBeTruthy();
    });
  });
});

// Listen-interface picker (Server page). See change: configurable-bind-host.
describe("SettingsPanel listen-interface picker", () => {
  const NIC = { name: "en0", address: "10.0.0.5", netmask: "255.255.255.0", cidr: "10.0.0.0/24" };

  function mockFetchWithInterfaces(configOverrides?: any) {
    const cfg = {
      port: 8000, piPort: 9999, autoStart: true, autoShutdown: false,
      shutdownIdleSeconds: 300, spawnStrategy: "headless", tunnel: { enabled: true },
      devBuildOnReload: false,
      memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
      ...configOverrides,
    };
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/network-interfaces") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: [NIC] }) });
      }
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: cfg }) });
      }
      if (url === "/api/config" && options?.method === "PUT") {
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/server");
  });

  afterEach(() => cleanup());

  const modeSelect = () => within(screen.getByTestId("listen-interface-field")).getByRole("combobox", { name: "Who can connect" }) as HTMLSelectElement;

  it("renders the three listen options and no warning by default (loopback)", async () => {
    global.fetch = mockFetchWithInterfaces();
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("listen-interface-field"));
    await waitFor(() => expect(within(modeSelect()).getAllByRole("option")).toHaveLength(3));

    expect(within(modeSelect()).getByText("Only this computer (127.0.0.1)")).toBeTruthy();
    expect(within(modeSelect()).getByText("Any device on my network (0.0.0.0)")).toBeTruthy();
    expect(within(modeSelect()).getByText("One network interface…")).toBeTruthy();
    expect(screen.queryByTestId("listen-exposure-warning")).toBeNull();
  });

  it("shows the exposure warning when All interfaces is selected without guard config", async () => {
    global.fetch = mockFetchWithInterfaces();
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("listen-interface-field"));

    fireEvent.change(modeSelect(), { target: { value: "all" } });
    await waitFor(() => expect(screen.getByTestId("listen-exposure-warning")).toBeTruthy());
  });

  it("suppresses the exposure warning when trusted networks are configured", async () => {
    global.fetch = mockFetchWithInterfaces({ trustedNetworks: ["10.0.0.0/24"] });
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("listen-interface-field"));

    fireEvent.change(modeSelect(), { target: { value: "all" } });
    // Mode flips to all, but guard config suppresses the warning.
    expect(screen.queryByTestId("listen-exposure-warning")).toBeNull();
  });

  it("exposes the detected NIC under One network interface", async () => {
    global.fetch = mockFetchWithInterfaces();
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("listen-interface-field"));

    // The interface option is offered once GET /api/network-interfaces resolves.
    await waitFor(() => expect(within(modeSelect()).getAllByRole("option")).toHaveLength(3));
    fireEvent.change(modeSelect(), { target: { value: "specific" } });
    await waitFor(() => screen.getByTestId("listen-interface-select"));
    const select = screen.getByTestId("listen-interface-select") as HTMLSelectElement;
    expect(within(select).getByText("en0 — 10.0.0.5")).toBeTruthy();
  });
});

// Session-independent model catalogue behind the Default Model control.
// See change: settings-default-model-without-session.
describe("SettingsPanel model catalogue", () => {
  const jsonHeaders = { get: (h: string) => (h.toLowerCase() === "content-type" ? "application/json" : null) };

  function jsonRes(status: number, body: any) {
    return { ok: status >= 200 && status < 300, status, statusText: "", headers: jsonHeaders, json: () => Promise.resolve(body) };
  }

  /** Config + providers baseline; `models` decides how GET /api/models answers. */
  function mockFetchWithCatalogue(models: (url: string) => Promise<any>) {
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/models") return models(url);
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      if (url === "/api/config" && options?.method === "PUT") {
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }

  const CATALOGUE_OK = () =>
    Promise.resolve(jsonRes(200, { object: "list", data: [{ id: "openai/gpt-5", provider: "openai", input: ["text"] }] }));

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/default-model");
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  // X1
  it("renders the unavailable callout on 503 MODEL_PROXY_RUNTIME_MISSING", async () => {
    global.fetch = mockFetchWithCatalogue(() => Promise.resolve(jsonRes(503, { code: "MODEL_PROXY_RUNTIME_MISSING" })));
    render(<SettingsPanel />);
    await waitFor(() => expect(screen.getByTestId("default-model-catalogue-unavailable")).toBeTruthy());
  });

  // X2
  it("renders the unavailable callout on a network failure", async () => {
    global.fetch = mockFetchWithCatalogue(() => Promise.reject(new TypeError("Failed to fetch")));
    render(<SettingsPanel />);
    await waitFor(() => expect(screen.getByTestId("default-model-catalogue-unavailable")).toBeTruthy());
  });

  // X3
  it("renders the unavailable callout on a non-503 error status", async () => {
    global.fetch = mockFetchWithCatalogue(() => Promise.resolve(jsonRes(500, { error: "boom" })));
    render(<SettingsPanel />);
    await waitFor(() => expect(screen.getByTestId("default-model-catalogue-unavailable")).toBeTruthy());
  });

  // X4
  it("treats an empty catalogue as success, not as unavailable", async () => {
    global.fetch = mockFetchWithCatalogue(() => Promise.resolve(jsonRes(200, { object: "list", data: [] })));
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("default-model"));
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());
    expect(screen.queryByTestId("default-model-catalogue-unavailable")).toBeNull();
    fireEvent.click(screen.getByTestId("model-selector-button"));
    expect(screen.getByTestId("model-empty")).toBeTruthy();
  });

  // F1
  it("shows the loading state while the catalogue request is in flight", async () => {
    global.fetch = mockFetchWithCatalogue(() => new Promise(() => {}));
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("default-model"));
    expect(screen.getByTestId("default-model-catalogue-loading")).toBeTruthy();
    expect(screen.queryByTestId("default-model-catalogue-unavailable")).toBeNull();
  });

  // F2
  it("clears the loading state once the catalogue resolves", async () => {
    let resolve!: (v: any) => void;
    global.fetch = mockFetchWithCatalogue(() => new Promise((r) => { resolve = r; }));
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("default-model-catalogue-loading"));
    resolve(jsonRes(200, { object: "list", data: [{ id: "openai/gpt-5", provider: "openai" }] }));
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());
    fireEvent.click(screen.getByTestId("model-selector-button"));
    expect(screen.getAllByTestId("model-row").some((r) => r.textContent?.includes("gpt-5"))).toBe(true);
  });

  // X6 + P1: the client bound resolves a hung request into the callout.
  it("times out a hung catalogue request into the unavailable callout", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    global.fetch = mockFetchWithCatalogue(() => new Promise(() => {}));
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("default-model-catalogue-loading"));
    await vi.advanceTimersByTimeAsync(10_000);
    await waitFor(() => expect(screen.getByTestId("default-model-catalogue-unavailable")).toBeTruthy());
    expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull();
  });

  // X5: session models survive a catalogue failure.
  it("still offers session models when the catalogue is unavailable", async () => {
    global.fetch = mockFetchWithCatalogue(() => Promise.resolve(jsonRes(503, { code: "MODEL_PROXY_RUNTIME_MISSING" })));
    render(<SettingsPanel availableModels={[{ provider: "anthropic", id: "claude-4" }]} />);
    await waitFor(() => screen.getByTestId("default-model-catalogue-unavailable"));
    fireEvent.click(screen.getByTestId("model-selector-button"));
    const rows = screen.getAllByTestId("model-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("claude-4");
  });


  // Spec: proxy editors are sourced from the catalogue alone, the Default Model
  // control from the union.
  it("offers a session-only model to the Default Model control but not to the proxy editors", async () => {
    global.fetch = mockFetchWithCatalogue(CATALOGUE_OK);
    render(<SettingsPanel availableModels={[{ provider: "anthropic", id: "claude-4" }]} />);
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());

    fireEvent.click(screen.getByTestId("model-selector-button"));
    const labels = screen.getAllByTestId("model-row").map((r) => r.textContent ?? "");
    expect(labels.some((l) => l.includes("gpt-5"))).toBe(true);
    expect(labels.some((l) => l.includes("claude-4"))).toBe(true);

    // The proxy editors live on the Providers page and read the catalogue only.
    cleanup();
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/models") {  return CATALOGUE_OK(); }
      if (url === "/api/provider-auth/status") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      }
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, data: { ...mockConfig, modelProxy: { enabled: true } } }),
        });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/model-proxy");
    render(<SettingsPanel availableModels={[{ provider: "anthropic", id: "claude-4" }]} />);
    await waitFor(() => screen.getByTestId("preferred-models-editor"));
    const editor = screen.getByTestId("preferred-models-editor");
    fireEvent.click(within(editor).getByTestId("model-selector-button"));
    await waitFor(() => screen.getByTestId("model-row"));
    // Portaled panel — rows resolve from `screen`; only the proxy editor's
    // dropdown is open. See change: fix-composer-popover-layering.
    const proxyLabels = screen.getAllByTestId("model-row").map((r) => r.textContent ?? "");
    expect(proxyLabels.some((l) => l.includes("gpt-5"))).toBe(true);
    expect(proxyLabels.some((l) => l.includes("claude-4"))).toBe(false);
  });

  // F5: a session connecting while Settings is open converges the options to
  // the union — catalogue rows retained, session rows added, no duplicates.
  // (Level-shifted from e2e: `models_list` arrives as a prop from App, so the
  // observable is a prop change, not a browser interaction.)
  it("converges to the union when a session's models arrive while Settings is open", async () => {
    global.fetch = mockFetchWithCatalogue(CATALOGUE_OK);
    const { rerender } = render(<SettingsPanel />);
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());

    rerender(
      <SettingsPanel
        availableModels={[
          { provider: "openai", id: "gpt-5", name: "GPT-5" },
          { provider: "anthropic", id: "claude-4" },
        ]}
      />,
    );

    fireEvent.click(screen.getByTestId("model-selector-button"));
    const rows = screen.getAllByTestId("model-row");
    expect(rows).toHaveLength(2);
    expect(rows.some((r) => r.textContent?.includes("claude-4"))).toBe(true);
    // Collision resolved in the session row's favour: its display name renders.
    expect(rows.some((r) => r.textContent?.includes("GPT-5"))).toBe(true);
  });

  /** Providers page with one api_key provider row, so credential writes can run. */
  function mockFetchProvidersPage(apiKeyAuthenticated: boolean) {
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/models") return CATALOGUE_OK();
      if (url === "/api/provider-auth/status") {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve([
            { id: "openai", name: "OpenAI", flowType: "api_key", authenticated: apiKeyAuthenticated, configured: apiKeyAuthenticated },
          ]),
        });
      }
      if (url === "/api/providers") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, providers: {}, health: {} }) });
      }
      if (url.includes("/api/provider-auth/catalogue-ready")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ ready: true }) });
      }
      if (url === "/api/provider-auth/api-key") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
      }
      if (url.startsWith("/api/provider-auth/") && options?.method === "DELETE") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }

  /** Remove lives in the provider row's ⋮ menu and asks first (#1216). */
  async function removeProvider() {
    fireEvent.click(await screen.findByTestId("settings-overflow-menu"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    fireEvent.click(await screen.findByTestId("provider-remove-confirm-confirm"));
  }

  const catalogueCalls = (mock: any) => mock.mock.calls.filter((c: any[]) => c[0] === "/api/models").length;

  // X7: an API-key save issues exactly one new GET /api/models, off its
  // response — the write path now flows through the Add-provider dialog and
  // the section's single dispatch funnel.
  it("refetches the catalogue after an API-key save", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = mockFetchProvidersPage(false);
    global.fetch = fetchMock;
    setPath("/settings/providers");
    render(<SettingsPanel />);
    await waitFor(() => expect(catalogueCalls(fetchMock)).toBe(1));

    fireEvent.click(await screen.findByTestId("add-provider-button"));
    fireEvent.click(await screen.findByText("OpenAI"));
    fireEvent.change(await screen.findByLabelText(/api key/i), { target: { value: "sk-test" } });
    fireEvent.click(screen.getByTestId("dialog-submit"));

    await waitFor(() => expect(catalogueCalls(fetchMock)).toBe(2));
    // Triggered by the save's response, not by a timer: no further elapsed time
    // may produce another request.
    await vi.advanceTimersByTimeAsync(30_000);
    expect(catalogueCalls(fetchMock)).toBe(2);
  });

  // F3: last RESPONSE wins — R1 is issued first, R2 second, R2 answers FIRST
  // and R1 answers second, so R1's payload is the rendered one.
  it("applies last-response-wins for out-of-order catalogue responses", async () => {
    const pending: Array<(v: any) => void> = [];
    const fetchMock = mockFetchProvidersPage(true);
    // Every /api/models call parks until explicitly resolved, in call order.
    const parking = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/models") return new Promise((r) => { pending.push(r as any); });
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, data: { ...mockConfig, modelProxy: { enabled: true } } }),
        });
      }
      return fetchMock(url, options);
    });
    global.fetch = parking;
    setPath("/settings/providers");
    render(<SettingsPanel />);
    await waitFor(() => expect(pending).toHaveLength(1)); // R1

    // A credential removal issues R2 while R1 is still in flight.
    await removeProvider();
    await waitFor(() => expect(pending).toHaveLength(2));

    // R2 answers first…
    pending[1](jsonRes(200, { object: "list", data: [{ id: "openai/r2-model", provider: "openai" }] }));
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());
    // …then R1 answers, and being the LAST response it is what renders.
    pending[0](jsonRes(200, { object: "list", data: [{ id: "openai/r1-model", provider: "openai" }] }));

    // The proxy editors live on Model proxy; the catalogue they read is the shell-wide one.
    gotoPage("Model proxy");
    const editor = await screen.findByTestId("preferred-models-editor");
    fireEvent.click(within(editor).getByTestId("model-selector-button"));
    await waitFor(() => {
      // Portaled panel — see change: fix-composer-popover-layering.
      const labels = screen.getAllByTestId("model-row").map((r) => r.textContent ?? "");
      expect(labels.some((l) => l.includes("r1-model"))).toBe(true);
      expect(labels.some((l) => l.includes("r2-model"))).toBe(false);
    });
  });

  // A failed REFETCH must not blank a catalogue that already loaded: the proxy
  // editors would lose every option on one transient 503. The callout still
  // fires, so the failure is reported rather than swallowed.
  it("keeps the last good catalogue when a refetch fails, and still reports the failure", async () => {
    let fail = false;
    const fetchMock = mockFetchProvidersPage(true);
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/models") {
        return fail ? Promise.resolve(jsonRes(503, { code: "MODEL_PROXY_RUNTIME_MISSING" })) : CATALOGUE_OK();
      }
      return fetchMock(url, options);
    });
    setPath("/settings/default-model");
    render(<SettingsPanel />);
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());

    fail = true;
    // Trigger a refetch through the real credential path.
    gotoPage("Providers");
    await removeProvider();
    await waitFor(() => expect(screen.queryByTestId("default-model-catalogue-loading")).toBeNull());

    gotoPage("Default model & roles");
    await waitFor(() => expect(screen.getByTestId("default-model-catalogue-unavailable")).toBeTruthy());
    fireEvent.click(screen.getByTestId("model-selector-button"));
    expect(screen.getAllByTestId("model-row").some((r) => r.textContent?.includes("gpt-5"))).toBe(true);
  });

  // X9: removing a provider credential refetches the catalogue.
  it("refetches the catalogue after a provider credential is removed", async () => {
    const fetchMock = mockFetchProvidersPage(true);
    global.fetch = fetchMock;
    setPath("/settings/providers");
    render(<SettingsPanel />);
    await waitFor(() => expect(catalogueCalls(fetchMock)).toBe(1));

    await removeProvider();
    await waitFor(() => expect(catalogueCalls(fetchMock)).toBe(2));
  });
});

// Sessions Default Model picker inherits favorites from the model-config
// context with no call-site wiring. See change: model-picker-everywhere-favorites
// (test-plan F1; design D1 — the Settings pickers already sit inside the provider).
describe("SettingsPanel default model favorites (model-picker-everywhere-favorites)", () => {
  const MODELS = [
    { provider: "anthropic", id: "a" },
    { provider: "anthropic", id: "b" },
  ];

  function ctxValue(over: Partial<ModelConfigValue> = {}): ModelConfigValue {
    return {
      setModel: () => {},
      setThinkingLevel: () => {},
      toggleFavorite: () => {},
      refreshModels: () => {},
      openProviderSettings: () => {},
      notify: () => {},
      ...over,
    };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/default-model");
  });
  afterEach(() => {
    cleanup();
    installNoAliasProvider(false);
  });

  it("F1: Sessions Default Model picker shows + toggles context favorites with no props", async () => {
    global.fetch = mockFetchConfig();
    const toggle = vi.fn();
    render(
      <ModelConfigProvider value={ctxValue({ favorites: ["anthropic/a"], toggleFavorite: toggle })}>
        <SettingsPanel availableModels={MODELS} />
      </ModelConfigProvider>,
    );
    await waitFor(() => screen.getByTestId("default-model"));

    fireEvent.click(screen.getByTestId("model-selector-button"));
    const rows = screen.getAllByTestId("model-row");
    const aRow = rows.find((r) => r.textContent?.trim() === "anthropic/a")!;
    expect(within(aRow).getByTestId("model-fav-toggle").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(aRow).getByTestId("model-fav-toggle"));
    expect(toggle).toHaveBeenCalledWith("anthropic/a", false);
  });
});

// ── archive-sessions-lazy-load: Sessions page archive fields ─────────────
// #E33 BVA: archiveAfterDays -1 → error + Save disabled; 0 and 14 ok;
// sweep interval 0 → error, 1 ok; Save carries sessionList.archiveAfterDays.
// See change: archive-sessions-lazy-load.
describe("SettingsPanel — archive fields (archive-sessions-lazy-load)", () => {
  it("renders the archive fields with defaults 30 / 60 when sessionList config is absent", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/sessions");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Archive ended sessions after"));

    expect(screen.getByDisplayValue("30")).toBeTruthy();
    expect(screen.getByDisplayValue("60")).toBeTruthy();
  });

  // test-plan #E27: `0` disables AGE-BASED archiving only — sessions declared
  // disposable still archive on end. See change: archive-service-sessions-on-end.
  it("E27: the archive-after hint scopes 0 to age-based auto-archive", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/sessions");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Archive ended sessions after"));

    fireEvent.click(within(screen.getByTestId("archive-after")).getByRole("button", { name: /Archive ended sessions after/ }));
    expect(screen.getByText(/0 turns age-based archiving off/)).toBeTruthy();
  });

  it("E33: archiveAfterDays -1 shows an error and disables Save; 0 and 14 are valid", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/sessions");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Archive ended sessions after"));

    const input = screen.getByDisplayValue("30");
    fireEvent.change(input, { target: { value: "-1" } });
    expect(screen.getByTestId("archive-after-days-error")).toBeTruthy();
    expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "0" } });
    expect(screen.queryByTestId("archive-after-days-error")).toBeNull();
    expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled).toBe(false);

    fireEvent.change(input, { target: { value: "14" } });
    expect(screen.queryByTestId("archive-after-days-error")).toBeNull();
  });

  it("E33: sweep interval 0 shows an error; 1 is valid; Save persists sessionList.archiveAfterDays=14", async () => {
    let putBody: any = undefined;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      if (url === "/api/providers") {
        return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
      }
      if (url === "/api/config" && options?.method === "PUT") {
        putBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/sessions");

    render(<SettingsPanel />);
    await waitFor(() => screen.getByText("Archive ended sessions after"));

    const daysInput = screen.getByDisplayValue("30");
    const sweepInput = screen.getByDisplayValue("60");

    fireEvent.change(sweepInput, { target: { value: "0" } });
    expect(screen.getByTestId("archive-sweep-interval-error")).toBeTruthy();
    expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(sweepInput, { target: { value: "1" } });
    expect(screen.queryByTestId("archive-sweep-interval-error")).toBeNull();

    fireEvent.change(daysInput, { target: { value: "14" } });
    await waitFor(() => screen.getByTestId("save-btn"));
    fireEvent.click(screen.getByTestId("save-btn"));

    await waitFor(() => expect(putBody).toBeDefined());
    expect(putBody.sessionList).toBeDefined();
    expect(putBody.sessionList.archiveAfterDays).toBe(14);
    expect(putBody.sessionList.archiveSweepIntervalMinutes).toBe(1);
  });
});

// ── gate-changed-on-disk-by-content: Editor large-file limit (General page) ─
// #E17 BVA/EP field validation; #E18 save path + General page dirty chip.
// See change: gate-changed-on-disk-by-content.
describe("SettingsPanel — editor large-file limit (gate-changed-on-disk-by-content)", () => {
  const LABEL = "Large-file limit";
  const field = () => screen.getByTestId("editor-large-file-limit-input") as HTMLInputElement;

  it("shows 10 when the config omits the editor block", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/chat");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByText(LABEL));
    expect(field().value).toBe("10");
  });

  it("E17: 1 and 256 are valid; 0, 257, 12.5 and abc are flagged and block Save", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/chat");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByText(LABEL));

    for (const [value, valid] of [
      ["1", true],
      ["256", true],
      ["0", false],
      ["257", false],
      ["12.5", false],
      ["abc", false],
    ] as const) {
      fireEvent.change(field(), { target: { value } });
      if (valid) {
        expect(screen.queryByTestId("editor-large-file-limit-error"), value).toBeNull();
        expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled, value).toBe(false);
      } else {
        expect(screen.getByTestId("editor-large-file-limit-error"), value).toBeTruthy();
        expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled, value).toBe(true);
      }
    }
  });

  it("E18: 10 → 64 marks Chat dirty before save and PUTs { editor: { largeFileLimitMb: 64 } }", async () => {
    let putBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      if (url === "/api/config" && options?.method === "PUT") {
        putBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/chat");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByText(LABEL));

    fireEvent.change(field(), { target: { value: "64" } });
    await waitFor(() => screen.getByTestId("settings-save-bar"));
    expect(screen.getByTestId("save-bar-page-chat")).toBeTruthy();

    fireEvent.click(screen.getByTestId("save-btn"));
    await waitFor(() => expect(putBody).toBeDefined());
    expect(putBody).toEqual({ editor: { largeFileLimitMb: 64 } });
  });

  it("review: the unsaved-changes dialog Save path never persists while the limit field is invalid", async () => {
    let putBody: any;
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      if (url === "/api/config" && options?.method === "PUT") {
        putBody = JSON.parse(options.body);
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    setPath("/settings/chat");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByText(LABEL));

    // 64 reaches the draft; the invalid "abc" is refused but stays displayed with an error.
    fireEvent.change(field(), { target: { value: "64" } });
    fireEvent.change(field(), { target: { value: "abc" } });
    expect(screen.getByTestId("editor-large-file-limit-error")).toBeTruthy();

    const back = within(screen.getByTestId("settings-header")).getAllByRole("button")[0];
    fireEvent.click(back);
    await waitFor(() => screen.getByTestId("unsaved-changes-dialog"));
    fireEvent.click(screen.getByTestId("unsaved-save"));

    // Give a (wrongly) persisting save the chance to fire before asserting it did not.
    await waitFor(() => expect(screen.queryByTestId("unsaved-changes-dialog")).toBeNull());
    expect(putBody).toBeUndefined();
  });

  it("computeConfigPartial: unchanged limit emits no editor key; CONFIG_FIELD_PAGE maps editor to chat", async () => {
    const { computeConfigPartial, CONFIG_FIELD_PAGE } = await import("../settings/SettingsPanel.js");
    const base = { ...mockConfig } as any;
    expect(computeConfigPartial(base, base).editor).toBeUndefined();
    expect(computeConfigPartial({ ...base, editor: { largeFileLimitMb: 64 } }, base)).toEqual({
      editor: { largeFileLimitMb: 64 },
    });
    expect(CONFIG_FIELD_PAGE.editor).toBe("chat");
  });
});

// Models nav group + promoted plugin entries.
// See change: promote-model-roles-settings (test-plan #F1, #F4, #X1).
describe("SettingsPanel Models nav group", () => {
  const rolesNav = { group: "models", label: "Budget", description: "Pick how much each model may cost." };
  // `budget` stands for any first-party add-on that asks for a Models entry. (`roles` itself has a
  // built-in home on Default model & roles and never gets a rail entry.)
  function rolesRow(o: { firstParty?: boolean; nav?: boolean; status?: Record<string, unknown> } = {}) {
    return {
      id: "budget",
      displayName: "Budget",
      priority: 100,
      ...(o.firstParty === undefined ? {} : { firstParty: o.firstParty }),
      hasServer: true,
      hasBridge: false,
      hasClient: true,
      claims: [
        { slot: "settings-section", component: "BuiltInRolesSettings", ...(o.nav === false ? {} : { nav: rolesNav }) },
      ],
      requires: null,
      status: { id: "budget", displayName: "Budget", enabled: true, loaded: true, claims: 1, ...(o.status ?? {}) },
    };
  }
  function mockFetchWithPlugins(rows: unknown[]) {
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      if (url.endsWith("/api/plugins")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, plugins: rows }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }
  const groupItems = (groupEl: Element) =>
    Array.from(groupEl.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim().replace(/Not set.*$/, ""));

  beforeEach(() => {
    vi.restoreAllMocks();
    // Plugins subtree is collapsed by default; pre-expand it (explicit choice).
    localStorage.setItem("dashboard:settings-plugins-expanded", "true");
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/general");
  });
  afterEach(() => {
    cleanup();
    localStorage.removeItem("dashboard:settings-plugins-expanded");
    vi.unstubAllGlobals();
  });

  it("F1: Models is the first group, holding Providers, Default model & roles, Model proxy then a promoted add-on; Appearance stays active", async () => {
    vi.stubGlobal("fetch", mockFetchWithPlugins([rolesRow({ firstParty: true })]));
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    await waitFor(() => expect(within(rail).getByTestId("nav-promoted-budget")).toBeTruthy());
    const groups = rail.querySelectorAll("[data-testid^='settings-nav-group-']:not([data-testid^='settings-nav-group-label-'])");
    expect(groups[0].getAttribute("data-testid")).toBe("settings-nav-group-models");
    expect(groups[0].textContent).toContain("Models");
    expect(groupItems(groups[0])).toEqual(["Providers", "Default model & roles", "Model proxy", "Budget"]);
    const ext = within(rail).getByTestId("settings-nav-group-extend");
    expect(groupItems(ext)).not.toContain("Providers");
    const active = rail.querySelectorAll("[aria-current='page']");
    expect(active).toHaveLength(1);
    expect(active[0].textContent).toContain("Appearance");
  });

  it("embedded plugins (Skill Atlas on Library, Roles on Default model & roles) get no rail entry (settings-plugin-page-placement-seam)", async () => {
    const atlasRow = {
      ...rolesRow({ firstParty: true, nav: false }),
      id: "skill-atlas",
      displayName: "Skill Atlas",
      claims: [{ slot: "settings-section", component: "SkillAtlasSettings", placement: { kind: "embed", page: "library", title: "Skill Atlas" } }],
      status: { id: "skill-atlas", displayName: "Skill Atlas", enabled: true, loaded: true, claims: 1 },
    };
    const rolesPlugin = {
      ...rolesRow({ firstParty: true, nav: false }),
      id: "roles",
      displayName: "Roles",
      claims: [{ slot: "settings-section", component: "BuiltInRolesSettings", placement: { kind: "embed", page: "default-model", title: "Roles" } }],
      status: { id: "roles", displayName: "Roles", enabled: true, loaded: true, claims: 1 },
    };
    vi.stubGlobal("fetch", mockFetchWithPlugins([atlasRow, rolesPlugin]));
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    await act(async () => {});
    for (const id of ["skill-atlas", "roles"]) {
      expect(within(rail).queryByTestId(`nav-promoted-${id}`)).toBeNull();
      expect(within(rail).queryByTestId(`nav-plugin-${id}`)).toBeNull();
    }
    expect(rail.textContent).not.toContain("Resources");
  });

  it("F4: a promoted entry carries the same error health dot a Plugins child uses", async () => {
    vi.stubGlobal(
      "fetch",
      mockFetchWithPlugins([rolesRow({ firstParty: true, status: { loaded: false, error: "boom" } })]),
    );
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    const dot = await within(rail).findByTestId("nav-plugin-status-budget");
    expect(dot.className).toContain("--severity-error-fg"); // severity token (align-ui-contract-recipes), no raw accent fill
    expect(dot.getAttribute("aria-label")).toBe("error");
    expect(within(rail).getByTestId("nav-promoted-budget").contains(dot)).toBe(true);
  });

  it("X1: an older server (no firstParty, no nav) leaves Models to its built-in pages", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", mockFetchWithPlugins([rolesRow({ nav: false })]));
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    await waitFor(() => expect(within(rail).getByTestId("nav-plugin-budget")).toBeTruthy());
    expect(groupItems(within(rail).getByTestId("settings-nav-group-models"))).toEqual(["Providers", "Default model & roles", "Model proxy"]);
    expect(within(rail).queryByTestId("nav-promoted-budget")).toBeNull();
    expect(within(rail).getByTestId("nav-plugin-budget").textContent).toContain("Budget");
    expect(errSpy).not.toHaveBeenCalled();
  });

  it("every built-in rail label is in the reserved promotion-label set (drift guard)", async () => {
    const { RESERVED_SETTINGS_LABELS, foldSettingsLabel } = await import("../../lib/settings-promotions.js");
    vi.stubGlobal("fetch", mockFetchWithPlugins([]));
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    // The Add-on settings toggle is named by its group label span (checked with the group labels).
    const labels = Array.from(rail.querySelectorAll("button:not([data-testid='nav-plugins-toggle'])")).map((b) => (b.textContent ?? "").trim().replace(/Not set.*$/, "").replace(/\d+ of \d+$/, ""));
    const groupLabels = Array.from(rail.querySelectorAll("[data-testid^='settings-nav-group-label-']")).map(
      (el) => (el.textContent ?? "").trim(),
    );
    expect(groupLabels).toEqual(["Models", "Extend", "Workspace", "Security & access", "System", "Add-on settings"]);
    for (const label of [...labels, ...groupLabels]) {
      expect(RESERVED_SETTINGS_LABELS.has(foldSettingsLabel(label))).toBe(true);
    }
  });
});

// The trusted-networks dropdown overlay is retired: Remote access › On my Wi-Fi offers this computer's networks as
// inline buttons (see remote-access-devices.test.tsx, 19.106). See change: redesign-settings-ux-and-onboarding.

// ADD-ONS rail group + collapsed Plugins subtree.
// See change: addons-hub-declutter (test-plan #F3).
describe("SettingsPanel Add-ons rail + collapsed Plugins subtree", () => {
  const PREF_KEY = "dashboard:settings-plugins-expanded";
  function pluginRow(id: string, displayName: string) {
    return {
      id,
      displayName,
      priority: 100,
      hasServer: true,
      hasBridge: false,
      hasClient: true,
      claims: [{ slot: "settings-section", component: `${displayName}Settings` }],
      requires: null,
      status: { id, displayName, enabled: true, loaded: true, claims: 1 },
    };
  }
  function mockFetchPlugins(rows: unknown[]) {
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && !options?.method) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
      }
      if (url.endsWith("/api/plugins")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, plugins: rows }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }
  const rows = [pluginRow("flows", "Flows"), pluginRow("goal", "Goal")];

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/general");
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("groups Add-ons, Library, Services and OpenSpec under the Extend rail group", async () => {
    vi.stubGlobal("fetch", mockFetchPlugins(rows));
    render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    const group = within(rail).getByTestId("settings-nav-group-extend");
    expect(within(group).getByTestId("settings-nav-group-label-extend").textContent).toBe("Extend");
    const names = Array.from(group.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim());
    expect(names).toEqual(["Add-ons", "Library", "Services", "OpenSpec"]);
    expect(within(rail).queryByRole("button", { name: "Packages" })).toBeNull();
    expect(within(rail).queryByRole("button", { name: "Plugins" })).toBeNull();
  });

  it("F3: starts collapsed with a child count; auto-expands on a child page without writing storage", async () => {
    vi.stubGlobal("fetch", mockFetchPlugins(rows));
    const first = render(<SettingsPanel />);
    const rail = await screen.findByTestId("settings-nav-rail");
    const toggle = await within(rail).findByTestId("nav-plugins-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("2");
    expect(within(rail).queryByTestId("nav-plugin-flows")).toBeNull();
    first.unmount();
    cleanup();

    setPath("/settings/plugins/flows");
    render(<SettingsPanel />);
    const rail2 = await screen.findByTestId("settings-nav-rail");
    const child = await within(rail2).findByTestId("nav-plugin-flows");
    expect(child.getAttribute("aria-current")).toBe("page");
    expect(within(rail2).getByTestId("nav-plugins-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(localStorage.getItem(PREF_KEY)).toBeNull();
  });

  it("F3: back to a non-plugin page collapses again; an explicit toggle persists across remount", async () => {
    vi.stubGlobal("fetch", mockFetchPlugins(rows));
    setPath("/settings/plugins/flows");
    const first = render(<SettingsPanel />);
    let rail = await screen.findByTestId("settings-nav-rail");
    await within(rail).findByTestId("nav-plugin-flows");
    first.unmount();
    cleanup();

    setPath("/settings/appearance");
    const second = render(<SettingsPanel />);
    rail = await screen.findByTestId("settings-nav-rail");
    expect((await within(rail).findByTestId("nav-plugins-toggle")).getAttribute("aria-expanded")).toBe("false");
    expect(within(rail).queryByTestId("nav-plugin-flows")).toBeNull();

    fireEvent.click(within(rail).getByTestId("nav-plugins-toggle"));
    expect(within(rail).getByTestId("nav-plugins-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(within(rail).getByTestId("nav-plugin-flows")).toBeTruthy();
    // Expanding in place never navigates.
    expect(window.location.pathname).toBe("/settings/appearance");
    expect(localStorage.getItem(PREF_KEY)).toBe("true");
    second.unmount();
    cleanup();

    render(<SettingsPanel />);
    rail = await screen.findByTestId("settings-nav-rail");
    expect((await within(rail).findByTestId("nav-plugins-toggle")).getAttribute("aria-expanded")).toBe("true");
    expect(within(rail).getByTestId("nav-plugin-goal")).toBeTruthy();
  });
});

// pi settings section + default-model mirror notices (Sessions page).
// See change: edit-pi-agent-settings.
describe("SettingsPanel pi settings + default-model mirror", () => {
  const MODELS = [{ provider: "openai", id: "gpt-4o", supportedThinkingLevels: ["off", "medium", "high"] }];

  const json = (body: unknown) =>
    Promise.resolve({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: () => Promise.resolve(body) });

  function mockFetch(putResponse: Record<string, unknown> = { success: true }) {
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") return json(putResponse);
      if (url === "/api/config") return json({ success: true, data: { ...mockConfig, defaultModel: "openai/gpt-4o" } });
      if (url === "/api/pi-settings") return json({ success: true, settings: {}, raw: "", etag: "absent" });
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/default-model");
  });
  afterEach(() => {
    cleanup();
    installNoAliasProvider(false);
  });

  async function saveThinkingHigh() {
    await waitFor(() => screen.getByTestId("default-model"));
    fireEvent.click(screen.getByTestId("model-selector-button"));
    fireEvent.click(screen.getByTestId("model-level-group").querySelector("[data-level='high']")!);
    await waitFor(() => screen.getByTestId("save-btn"));
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
  }

  it("F11 a failed mirror shows a warning inside the Default model callout; the save still counts as saved", async () => {
    global.fetch = mockFetch({ success: true, piMirror: { ok: false, error: "busy" } });
    render(<SettingsPanel availableModels={MODELS} />);
    await saveThinkingHigh();
    const warning = await screen.findByTestId("default-model-pi-mirror-warning");
    expect(warning.textContent).toMatch(/busy/);
    expect(await screen.findByTestId("settings-saved")).toBeTruthy();
  });

  it("F11 a skipped mirror shows an info notice", async () => {
    global.fetch = mockFetch({ success: true, piMirror: { ok: true, skipped: "no-provider-separator" } });
    render(<SettingsPanel availableModels={MODELS} />);
    await saveThinkingHigh();
    expect(await screen.findByTestId("default-model-pi-mirror-skipped")).toBeTruthy();
    expect(screen.queryByTestId("default-model-pi-mirror-warning")).toBeNull();
  });

  it("F11 no piMirror in the response → no notice", async () => {
    global.fetch = mockFetch({ success: true });
    render(<SettingsPanel availableModels={MODELS} />);
    await saveThinkingHigh();
    await screen.findByTestId("settings-saved");
    expect(screen.queryByTestId("default-model-pi-mirror-warning")).toBeNull();
    expect(screen.queryByTestId("default-model-pi-mirror-skipped")).toBeNull();
  });

  it("F1 the rail has a pi item under System and the Sessions page has no pi settings section", async () => {
    setPath("/settings/sessions");
    global.fetch = mockFetch();
    render(<SettingsPanel availableModels={MODELS} />);
    await screen.findByTestId("retry-settings-section");
    expect(screen.queryByTestId("pi-settings-section")).toBeNull();
    expect(screen.queryByTestId("pi-settings-page")).toBeNull();
    const rail = await screen.findByTestId("settings-nav-rail");
    const group = within(rail).getByTestId("settings-nav-group-system");
    expect(within(group).getByRole("button", { name: "pi" })).toBeTruthy();
  });

  it("F1 the pi settings page puts its notes in the header ? tip under /settings/pi-settings", async () => {
    setPath("/settings/pi-settings");
    global.fetch = mockFetch();
    render(<SettingsPanel availableModels={MODELS} />);
    await screen.findByTestId("pi-settings-page");
    // The reload/global-only context lives in the "?" after the header sentence, not a banner.
    expect(screen.queryByTestId("pi-settings-reload-note")).toBeNull();
    const help = within(screen.getByTestId("settings-page-header")).getByRole("button", { name: "About pi" });
    fireEvent.click(help);
    const tip = await screen.findByTestId("settings-help-tip");
    expect(tip.textContent).toMatch(/reloads running sessions/);
    expect(tip.textContent).toMatch(/global file/);
    // The Sessions-only sections are not on this page.
    expect(screen.queryByTestId("retry-settings-section")).toBeNull();
  });

  it("F1 the drift banner still shows on the new page when the dashboard default differs from pi's", async () => {
    setPath("/settings/pi-settings");
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/config") return json({ success: true, data: { ...mockConfig, defaultModel: "openai/gpt-4o" } });
      if (url === "/api/pi-settings") {
        return json({ success: true, settings: { defaultProvider: "anthropic", defaultModel: "x" }, raw: "{}", etag: "e", themes: [], legacyCredentials: [] });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    render(<SettingsPanel availableModels={MODELS} />);
    expect(await screen.findByTestId("pi-settings-drift")).toBeTruthy();
  });
});

// Security ▸ Network access: trust-mode radio, consequence/migration callouts,
// pair-mode refused peers. See change: retire-trusted-networks-bypass
// (test-plan #F1–#F6).
describe("SettingsPanel Security ▸ Network access", () => {
  const jsonRes = (body: unknown) => ({
    ok: true,
    status: 200,
    headers: { get: (h: string) => (h.toLowerCase() === "content-type" ? "application/json" : null) },
    json: () => Promise.resolve(body),
  });

  interface Scenario {
    config?: Record<string, unknown>;
    posture?: Record<string, unknown> | null;
    blockEvents?: Array<{ ip: string; count: number; trustable: boolean }>;
  }

  let puts: any[];

  function mockNetworkFetch(s: Scenario) {
    puts = [];
    const cfg = { ...mockConfig, auth: { secret: "", providers: {}, bypassHosts: ["192.168.16.0/24"] }, ...s.config };
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
      const method = options?.method ?? "GET";
      if (url === "/api/config" && method === "PUT") {
        puts.push(JSON.parse(options.body));
        return Promise.resolve(jsonRes({ success: true }));
      }
      if (url === "/api/config") return Promise.resolve(jsonRes({ success: true, data: cfg }));
      if (url === "/api/health") return Promise.resolve(jsonRes({ trustPosture: s.posture ?? null }));
      if (url === "/api/tunnel/block-events") {
        const events = (s.blockEvents ?? []).map((e) => ({ firstSeen: 1, lastSeen: 2, ...e }));
        return Promise.resolve(jsonRes({ success: true, data: { events } }));
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    }) as unknown as typeof fetch;
  }

  const posture = (over: Record<string, unknown> = {}) => ({
    trustedHasLoopback: false,
    trustMode: "legacy",
    trustModeOrigin: "upgrade",
    networkOnly: { admissions: 9, distinctPeers: 3, lastAt: 1 },
    ...over,
  });

  // The mode radios became the legacy "Trust whole networks" switch in Remote access › On my Wi-Fi.
  const legacySwitch = () => screen.getByRole("switch", { name: "Trust whole networks" });
  const isLegacy = () => legacySwitch().getAttribute("aria-checked") === "true";
  const setPair = () => { if (isLegacy()) fireEvent.click(legacySwitch()); };
  const setLegacy = () => { if (!isLegacy()) fireEvent.click(legacySwitch()); };
  const addRange = (v: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Other range" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Other range" }), { target: { value: v } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
  };
  const openSecurity = async () => {
    setPath("/settings/remote-access");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("pair-a-device"));
    fireEvent.click(screen.getByTestId("remote-access-card-wifi-toggle"));
    await screen.findByTestId("legacy-toggle");
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
  });
  afterEach(() => cleanup());

  // F1 — draft until Save; the switch reflects the saved mode, not the list.
  it("F1 mode switch is a draft: stays on the saved mode across list edits, writes only on Save", async () => {
    mockNetworkFetch({ config: { network: { trustMode: "legacy", trustModeOrigin: "upgrade" } }, posture: posture() });
    await openSecurity();
    expect(isLegacy()).toBe(true);

    addRange("10.1.2.3");
    expect(isLegacy()).toBe(true);

    setPair();
    expect(isLegacy()).toBe(false);
    expect(puts).toEqual([]);

    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].network).toEqual({ trustMode: "pair" });
    expect(puts[0].auth.bypassHosts).toContain("10.1.2.3");
  });

  // F2 — consequence callout decision table.
  it("F2 pair draft over saved legacy: counts device addresses, operate + in-page notes, LAN checkbox writes pairing", async () => {
    mockNetworkFetch({
      config: { network: { trustMode: "legacy", trustModeOrigin: "upgrade" }, pairing: { acceptLanRequests: false } },
      posture: posture(),
    });
    await openSecurity();
    expect(screen.queryByTestId("network-trust-mode-consequence")).toBeNull();
    setPair();
    const callout = screen.getByTestId("network-trust-mode-consequence");
    expect(callout.textContent).toContain("3 device addresses");
    expect(callout.textContent).toMatch(/Operate tier/);
    expect(callout.textContent).toMatch(/switch to this one in-page/);
    expect(callout.textContent).toMatch(/can't request access while LAN requests are off/);
    const box = within(callout).getByTestId("network-trust-accept-lan") as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    expect(puts).toEqual([]);

    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].network).toEqual({ trustMode: "pair" });
    expect(puts[0].pairing).toEqual({ acceptLanRequests: true });
  });

  it.each([
    ["no recent devices", posture({ networkOnly: { admissions: 0, distinctPeers: 0, lastAt: null } })],
    ["posture not disclosed", null],
  ])("F2 pair draft with %s: no number in the callout", async (_name, p) => {
    mockNetworkFetch({ config: { network: { trustMode: "legacy", trustModeOrigin: "upgrade" } }, posture: p });
    await openSecurity();
    setPair();
    const callout = screen.getByTestId("network-trust-mode-consequence");
    expect(callout.textContent).not.toMatch(/\d+ device address/);
    expect(callout.textContent).toMatch(/refused until each one pairs/);
    expect(callout.textContent).toMatch(/Operate tier/);
  });

  it("F2 LAN requests already on: no checkbox; switching the draft back to legacy writes nothing", async () => {
    mockNetworkFetch({
      config: { network: { trustMode: "legacy", trustModeOrigin: "upgrade" }, pairing: { acceptLanRequests: true } },
      posture: posture(),
    });
    await openSecurity();
    setPair();
    expect(screen.queryByTestId("network-trust-accept-lan")).toBeNull();
    expect(screen.getByTestId("network-trust-mode-consequence").textContent).not.toMatch(/LAN requests are off/);
    setLegacy();
    expect(screen.queryByTestId("network-trust-mode-consequence")).toBeNull();
    // Back on the saved mode the draft is clean: nothing to save, nothing written.
    await waitFor(() => expect(screen.queryAllByTestId("save-btn")).toHaveLength(0));
    expect(puts).toEqual([]);
  });

  it("F2 switching back to the saved mode drops a drafted LAN-requests change", async () => {
    mockNetworkFetch({ config: { network: { trustMode: "legacy", trustModeOrigin: "upgrade" } }, posture: posture() });
    await openSecurity();
    setPair();
    fireEvent.click(screen.getByTestId("network-trust-accept-lan"));
    setLegacy();
    await waitFor(() => expect(screen.queryAllByTestId("save-btn")).toHaveLength(0));
    expect(puts).toEqual([]);
  });

  // F3 — mode-dependent copy.
  it("F3 pair mode: 'may ask to join' heading, no full-access warning", async () => {
    mockNetworkFetch({ config: { network: { trustMode: "pair", trustModeOrigin: "operator" }, pairing: { acceptLanRequests: true } } });
    await openSecurity();
    const row = screen.getByTestId("trusted-networks");
    expect(row.textContent).toContain("Networks that may ask to join");
    expect(row.textContent).toContain("These networks may ask to join.");
    expect(screen.queryByTestId("legacy-warning")).toBeNull();
    expect(screen.queryByText("Hosts that skip sign-in")).toBeNull();
  });

  it("F3 legacy mode: 'Hosts that skip sign-in' heading and the full-control warning", async () => {
    mockNetworkFetch({ config: { network: { trustMode: "legacy", trustModeOrigin: "operator" } }, posture: posture({ networkOnly: { admissions: 0, distinctPeers: 0, lastAt: null } }) });
    await openSecurity();
    expect(screen.getByTestId("trusted-networks").textContent).toContain("Hosts that skip sign-in");
    expect(screen.getByTestId("legacy-warning").textContent).toMatch(/full control without pairing/);
    expect(screen.queryByTestId("network-trust-migration")).toBeNull();
  });

  it("F3 legacy with network-only devices: the Devices banner and the On my Wi-Fi callout both count the addresses", async () => {
    mockNetworkFetch({ config: { network: { trustMode: "legacy", trustModeOrigin: "upgrade" } }, posture: posture() });
    await openSecurity();
    await waitFor(() => screen.getByTestId("network-trust-migration"));
    expect(screen.getByTestId("network-trust-migration").textContent).toContain("3 device addresses");
    expect(screen.getByTestId("migration-banner").textContent).toContain("3 devices reach this dashboard by network trust only");
  });

  // F4 — refused peers in pair mode.
  it("F4 pair: refused peers are info rows (no Trust testid); allow-requests adds exactly that address", async () => {
    mockNetworkFetch({
      config: { network: { trustMode: "pair", trustModeOrigin: "operator" }, pairing: { acceptLanRequests: true } },
      blockEvents: [
        { ip: "192.168.16.31", count: 4, trustable: true },
        { ip: "198.51.100.23", count: 1, trustable: true },
      ],
    });
    await openSecurity();
    const eligible = await screen.findByTestId("block-event-192.168.16.31");
    expect(eligible.textContent).toMatch(/Request access/);
    expect(within(eligible).queryByRole("button")).toBeNull();
    expect(document.querySelectorAll('[data-testid^="block-event-trust-"]')).toHaveLength(0);

    const allow = screen.getByTestId("block-event-allow-requests-198.51.100.23");
    expect(allow.textContent).toMatch(/Allow requests from 198\.51\.100\.23/);
    fireEvent.click(allow);
    expect(screen.getByTestId("trusted-networks").textContent).toContain("198.51.100.23");
    expect(screen.getByTestId("trusted-networks").textContent).not.toMatch(/198\.51\.100\.0/);
    expect(puts).toEqual([]);

    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].auth.bypassHosts).toEqual(["192.168.16.0/24", "198.51.100.23"]);
    expect(puts[0].network).toBeUndefined();
  });

  it("F4 legacy keeps the Trust actions", async () => {
    mockNetworkFetch({
      config: { network: { trustMode: "legacy", trustModeOrigin: "operator" } },
      posture: posture({ networkOnly: { admissions: 0, distinctPeers: 0, lastAt: null } }),
      blockEvents: [{ ip: "198.51.100.23", count: 1, trustable: true }],
    });
    await openSecurity();
    expect(await screen.findByTestId("block-event-trust-198.51.100.23")).toBeTruthy();
    expect(screen.queryByTestId("block-event-allow-requests-198.51.100.23")).toBeNull();
  });

  // F5 — pair + LAN requests off; unrecognised stored value.
  it("F5 pair with LAN requests off: info callout with a control that writes through Save", async () => {
    mockNetworkFetch({ config: { network: { trustMode: "pair", trustModeOrigin: "operator" }, pairing: { acceptLanRequests: false } } });
    await openSecurity();
    const info = screen.getByTestId("network-trust-lan-off");
    expect(info.textContent).toMatch(/can't request access/);
    fireEvent.click(within(info).getByTestId("network-trust-accept-lan"));
    expect(puts).toEqual([]);
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].pairing).toEqual({ acceptLanRequests: true });
    expect(puts[0].network).toBeUndefined();
  });

  it("F5 unrecognised stored value: reads as pair, warning names the value, explicit choice saves", async () => {
    mockNetworkFetch({ config: { network: { trustMode: "open" }, pairing: { acceptLanRequests: false } } });
    await openSecurity();
    expect(isLegacy()).toBe(false);
    const warn = screen.getByTestId("network-trust-unrecognised");
    expect(warn.textContent).toContain('"open"');
    expect(screen.getByTestId("network-trust-lan-off")).toBeTruthy();
    fireEvent.click(within(warn).getByTestId("network-trust-save-explicit"));
    expect(screen.queryByTestId("network-trust-unrecognised")).toBeNull();
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].network).toEqual({ trustMode: "pair" });
  });

  // F6 — DOM order: notices come before the list, the legacy warning before the list too.
  it("F6 order: switch → callouts → advisory → refused rows → list → add", async () => {
    mockNetworkFetch({
      config: {
        network: { trustMode: "legacy", trustModeOrigin: "operator" },
        bindHost: "10.0.0.5",
        reachability: { resolvedBindHost: "10.0.0.5", pendingBindHost: "10.0.0.5", unreachable: ["192.168.1.0/24"], bindHostSource: "config" },
        auth: { secret: "", providers: {}, bypassHosts: ["192.168.1.0/24"] },
      },
      posture: posture({ trustModeOrigin: "operator" }),
      blockEvents: [{ ip: "198.51.100.23", count: 1, trustable: true }],
    });
    await openSecurity();
    await screen.findByTestId("network-trust-migration");
    await screen.findByTestId("block-event-198.51.100.23");
    const els = [
      legacySwitch(),
      screen.getByTestId("network-trust-migration"),
      screen.getByTestId("block-event-198.51.100.23"),
      screen.getByRole("button", { name: "Other range" }),
    ];
    for (let i = 1; i < els.length; i++) {
      expect(els[i - 1].compareDocumentPosition(els[i]) & Node.DOCUMENT_POSITION_FOLLOWING, `element ${i - 1} must precede ${i}`).toBeTruthy();
    }
  });

  it("F1 network is mapped to the Security page's dirty dot", async () => {
    const { CONFIG_FIELD_PAGE, computeConfigPartial } = await import("../settings/SettingsPanel.js");
    expect(CONFIG_FIELD_PAGE.network).toBe("remote-access");
    const base = { ...mockConfig, network: { trustMode: "legacy" } } as any;
    expect(computeConfigPartial({ ...base, network: { trustMode: "pair" } }, base)).toEqual({ network: { trustMode: "pair" } });
    expect(computeConfigPartial(base, base)).toEqual({});
  });
});

// Add-ons rail badge: the same count the Issues tab shows.
// See change: addons-hub-folder-view (test-plan #F12 rail half, #F13).
describe("SettingsPanel — Add-ons issue badge", () => {
  const pluginRow = (over: Record<string, unknown> = {}) => ({
    id: "apple-tools",
    displayName: "Apple Tools",
    claims: [],
    status: {
      id: "apple-tools",
      displayName: "Apple Tools",
      enabled: true,
      loaded: true,
      claims: 0,
      missingRequirements: ["${imcpServerPath}"],
      ...over,
    },
  });

  function fetchWith(plugins: unknown[], health: unknown) {
    const base = mockFetchConfig();
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/plugins") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, plugins }) });
      }
      if (url === "/api/packages/health") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: health }) });
      }
      return base(url, options);
    });
  }

  const healthy = { entries: [{ source: "npm:fine", status: "ok" }], summary: { ok: 1, staleNpm: 0, missingPath: 0, duplicateGroups: [] } };
  const stale = { entries: [{ source: "npm:gone", status: "stale-npm", reason: "x" }], summary: { ok: 0, staleNpm: 1, missingPath: 0, duplicateGroups: [] } };

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    __resetAddonIssuesStore();
    setPath("/settings/general");
  });
  afterEach(() => cleanup());

  it("shows plugin issues + health entries as one count on the Add-ons item", async () => {
    global.fetch = fetchWith([pluginRow()], stale);
    render(<SettingsPanel />);
    const badge = await screen.findByTestId("nav-addons-issues");
    expect(badge.textContent).toContain("2");
    // The count must not leak into the button's accessible name; it is its description.
    const rail = screen.getByTestId("settings-nav-rail");
    const button = within(rail).getByRole("button", { name: "Add-ons" });
    expect(document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent).toBe("2 add-ons need attention");
  });

  it("shows no badge when there are no issues", async () => {
    global.fetch = fetchWith([pluginRow({ missingRequirements: [] })], healthy);
    render(<SettingsPanel />);
    await waitFor(() => expect(screen.getByTestId("settings-nav-rail")).toBeTruthy());
    await waitFor(() =>
      expect((global.fetch as any).mock.calls.some(([u]: [string]) => u === "/api/packages/health")).toBe(true),
    );
    expect(screen.queryByTestId("nav-addons-issues")).toBeNull();
  });
});

// ─── Security ▸ open-enrolment banner (close-security-map-high-findings D3) ──

describe("SettingsPanel — Security open-enrolment banner (#F1–#F3)", () => {
  const authConfig = {
    ...mockConfig,
    auth: {
      secret: "***",
      providers: { github: { clientId: "id1", clientSecret: "***" } },
      allowedUsers: [] as string[],
    },
  };

  /** `diag` answers GET /api/auth/diagnostics; `saved` flips after the PUT so a re-fetch sees new posture. */
  function fetchWithDiagnostics(diag: () => any | Error | "403") {
    return vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/auth/diagnostics") {
        const v = diag();
        if (v instanceof Error) return Promise.reject(v);
        if (v === "403") return Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: "insufficient_scope" }) });
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: { authActive: true, openEnrolment: v } }) });
      }
      if (url === "/api/config" && options?.method === "PUT") {
        return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
      }
      if (url === "/api/config") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: authConfig }) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/remote-access");
  });
  afterEach(() => cleanup());

  it("#F1 no banner for []; role=status text banner naming the provider and mode (refused / open); above the provider list; no secret", async () => {
    global.fetch = fetchWithDiagnostics(() => []);
    render(<SettingsPanel />);
    // Sign-in sits in Remote access › Anyone with the link.
    fireEvent.click(await screen.findByTestId("remote-access-card-public-toggle"));
    await waitFor(() => screen.getByTestId("redirect-base-url-input"));
    await waitFor(() =>
      expect((global.fetch as any).mock.calls.some(([u]: [string]) => u === "/api/auth/diagnostics")).toBe(true),
    );
    expect(screen.queryByTestId("open-enrolment-banner")).toBeNull();
    cleanup();

    global.fetch = fetchWithDiagnostics(() => [
      { provider: "github", mode: "refused" },
      { provider: "keycloak", mode: "open" },
    ]);
    render(<SettingsPanel />);
    // Sign-in sits in Remote access › Anyone with the link.
    fireEvent.click(await screen.findByTestId("remote-access-card-public-toggle"));
    const banner = await screen.findByTestId("open-enrolment-banner");
    expect(banner.getAttribute("role")).toBe("status");
    // text, not colour-only
    expect(within(banner).getByTestId("open-enrolment-github").textContent).toMatch(/github.*refused/i);
    expect(within(banner).getByTestId("open-enrolment-keycloak").textContent).toMatch(/keycloak.*every issuer account/i);
    // above the provider list
    const github = screen.getAllByText(/GitHub/i)[0];
    expect(banner.compareDocumentPosition(github) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // no secret in the DOM
    expect(document.body.textContent).not.toMatch(/clientSecret|\*\*\*secret|id1secret/);
  });

  it("#F2 a caller below operate (diagnostics 403): no banner, no error toast/alert, no console error", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    global.fetch = fetchWithDiagnostics(() => "403");
    render(<SettingsPanel />);
    // Sign-in sits in Remote access › Anyone with the link.
    fireEvent.click(await screen.findByTestId("remote-access-card-public-toggle"));
    await waitFor(() => screen.getByTestId("redirect-base-url-input"));
    await waitFor(() =>
      expect((global.fetch as any).mock.calls.some(([u]: [string]) => u === "/api/auth/diagnostics")).toBe(true),
    );
    expect(screen.queryByTestId("open-enrolment-banner")).toBeNull();
    // (the page may carry unrelated alerts; none may mention the refused diagnostics fetch)
    for (const a of screen.queryAllByRole("alert")) expect(a.textContent).not.toMatch(/diagnostic|enrolment|sign-in|403|insufficient/i);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("#F3 the banner refreshes after a successful save; a failing re-fetch keeps the prior state without crashing", async () => {
    let posture: any = [{ provider: "github", mode: "refused" }];
    let failNext = false;
    global.fetch = fetchWithDiagnostics(() => (failNext ? new Error("network down") : posture));
    render(<SettingsPanel />);
    // Sign-in sits in Remote access › Anyone with the link.
    fireEvent.click(await screen.findByTestId("remote-access-card-public-toggle"));
    await screen.findByTestId("open-enrolment-banner");

    // save adds an allowed user; the server's posture is now empty
    posture = [];
    fireEvent.click(screen.getByTestId("add-user"));
    fireEvent.change(screen.getByRole("textbox", { name: "Who may sign in" }), { target: { value: "octocat" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await waitFor(() => expect(screen.queryByTestId("open-enrolment-banner")).toBeNull());

    // fetch failure after a later save: banner set stays as the last payload (here: none), no crash
    failNext = true;
    posture = [{ provider: "github", mode: "refused" }];
    fireEvent.click(screen.getByTestId("add-user"));
    fireEvent.change(screen.getByRole("textbox", { name: "Who may sign in" }), { target: { value: "hubot" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await waitFor(() =>
      expect((global.fetch as any).mock.calls.filter(([u]: [string]) => u === "/api/auth/diagnostics").length).toBeGreaterThanOrEqual(3),
    );
    expect(screen.queryByTestId("open-enrolment-banner")).toBeNull();
    expect(screen.getByTestId("redirect-base-url-input")).toBeTruthy();
  });
});

// ── Default model follows a role (See change: default-model-follows-role) ──
describe("SettingsPanel Default model role ref (F1–F7)", () => {
  const MODELS = [
    { provider: "anthropic", id: "claude-sonnet-5-5", supportedThinkingLevels: ["off", "low", "medium", "high"] },
    { provider: "anthropic", id: "claude-opus-5-5", supportedThinkingLevels: ["off", "low", "medium", "high"] },
  ];
  const json = (body: unknown) =>
    Promise.resolve({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: () => Promise.resolve(body) });
  const rolesBody = (opts: { planning?: string | null; coding?: string; active?: string | null } = {}) => {
    const planning = opts.planning === undefined ? "anthropic/claude-sonnet-5-5" : opts.planning;
    const live = [
      planning ? { role: "planning", assigned: true, model: planning, thinkingLevel: "high" } : { role: "planning", assigned: false },
      { role: "coding", assigned: true, model: opts.coding ?? "anthropic/claude-opus-5-5" },
      { role: "validate", assigned: false },
    ];
    const active = opts.active === undefined ? "Anthropic" : opts.active;
    return {
      object: "list",
      data: [
        { preset: null, active: active === null, roles: live },
        { preset: "Anthropic", active: active === "Anthropic", roles: [] },
        { preset: "Free", active: active === "Free", roles: [] },
      ],
    };
  };

  function mockFetch(opts: {
    config?: Record<string, unknown>;
    roles?: () => unknown;
    rolesStatus?: number;
    put?: Record<string, unknown>;
  }) {
    const puts: Record<string, unknown>[] = [];
    let rolesCalls = 0;
    // Since P4 the ModelSelector reads the browser alias registry: a `@` provider
    // double serves the same live group (and follows every later roles read, as
    // the roles plugin's feed does); a non-2xx roles API is no provider.
    const liveMap = () => aliasMapFromRows(((opts.roles ?? (() => rolesBody()))() as { data: Array<{ preset: string | null; roles: [] }> }).data.find((g) => g.preset === null)?.roles ?? []);
    const provider = opts.rolesStatus && opts.rolesStatus !== 200 ? (installNoAliasProvider(), undefined) : installBrowserAliasProvider(liveMap(), { loaded: true });
    // P5: the active named preset reaches core as the provider's `scope()` (dangling notice).
    if (provider) {
      provider.scope = () =>
        ((opts.roles ?? (() => rolesBody()))() as { data: Array<{ preset: string | null; active?: boolean }> }).data.find((g) => g.preset !== null && g.active)?.preset ?? null;
    }
    const fn = vi.fn().mockImplementation((url: string, options?: any) => {
      if (url === "/api/config" && options?.method === "PUT") {
        puts.push(JSON.parse(options.body));
        return json(opts.put ?? { success: true });
      }
      if (url === "/api/config") return json({ success: true, data: { ...mockConfig, defaultThinkingLevel: "", ...opts.config } });
      if (url === "/api/roles") {
        rolesCalls++;
        if (opts.rolesStatus && opts.rolesStatus !== 200) return Promise.resolve({ ok: false, status: opts.rolesStatus, json: () => Promise.resolve(null) });
        provider?.set(liveMap());
        return json((opts.roles ?? (() => rolesBody()))());
      }
      if (url === "/api/pi-settings") return json({ success: true, settings: {}, raw: "", etag: "absent" });
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    global.fetch = fn;
    return { puts, rolesCalls: () => rolesCalls, provider };
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/default-model");
  });
  afterEach(() => {
    cleanup();
    installNoAliasProvider(false);
  });

  const ready = async () => {
    await waitFor(() => screen.getByTestId("default-model"));
    await act(async () => {});
  };
  const openPicker = async () => {
    fireEvent.click(screen.getByTestId("model-selector-button"));
    await act(async () => {});
  };
  const pickRole = async (role: string) => {
    await openPicker();
    fireEvent.click(screen.getByTestId("model-tab-role"));
    fireEvent.click(screen.getByTestId("role-list").querySelector(`[data-role='${role}']`)!);
    await act(async () => {});
  };
  const save = async () => {
    await waitFor(() => screen.getByTestId("save-btn"));
    fireEvent.click(screen.getAllByTestId("save-btn")[0]);
    await act(async () => {});
  };

  it("F1 picking a role persists the ref and adopts the role level", async () => {
    const m = mockFetch({ config: { defaultModel: "anthropic/claude-opus-5-5", defaultThinkingLevel: "low" } });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    await pickRole("planning");
    await save();
    await waitFor(() => expect(m.puts).toHaveLength(1));
    expect(m.puts[0]).toEqual({ defaultModel: "@planning", defaultThinkingLevel: "" });
    const trigger = screen.getByTestId("model-trigger-role-ref");
    expect(trigger.textContent).toContain("@planning");
    expect(trigger.textContent).toContain("claude-sonnet-5-5");
  });

  it("F2 a concrete pick replaces a role ref", async () => {
    const m = mockFetch({ config: { defaultModel: "@planning" } });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    await openPicker();
    fireEvent.click(screen.getByTestId("model-tab-model"));
    fireEvent.click(screen.getAllByTestId("model-row").find((r) => r.textContent?.includes("claude-opus-5-5"))!);
    await save();
    await waitFor(() => expect(m.puts).toHaveLength(1));
    expect(m.puts[0]).toEqual({ defaultModel: "anthropic/claude-opus-5-5" });
  });

  it("F2 re-picking the role drops a hand-written suffix", async () => {
    const m = mockFetch({ config: { defaultModel: "@planning:low" } });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    await pickRole("planning");
    await save();
    await waitFor(() => expect(m.puts).toHaveLength(1));
    expect(m.puts[0]).toEqual({ defaultModel: "@planning" });
  });

  // extract-roles-from-core P5 (D4, C10): no alias provider after plugins loaded → the dangling
  // notice shows (no preset), like any unresolved alias; was "no notice" while core fetched /api/roles.
  it("F3 roles API absent → token shown, no Roles tab, no hint, dangling notice without a preset", async () => {
    mockFetch({ config: { defaultModel: "@planning" }, rolesStatus: 404 });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    expect(screen.getByTestId("model-selector-button").textContent).toContain("@planning");
    await openPicker();
    expect(screen.queryByTestId("model-tab-role")).toBeNull();
    expect(screen.queryByTestId("default-model-follows")).toBeNull();
    const notice = screen.getByTestId("default-model-dangling");
    expect(notice.textContent).toContain("@planning");
    expect(notice.textContent).toContain("has no model assigned.");
  });

  // settings-hotfix: the follow hint is retired; the selector's role-ref display is the only statement.
  it("F4 no follow hint: the selector shows the role and the model it resolves to", async () => {
    mockFetch({ config: { defaultModel: "@planning" } });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    const trigger = await screen.findByTestId("model-trigger-role-ref");
    await waitFor(() => expect(trigger.textContent).toContain("claude-sonnet-5-5"));
    expect(trigger.textContent).toContain("@planning");
    expect(screen.queryByTestId("default-model-follows")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Follows|Switching preset/);
  });

  it("F4 dangling notice for an unassigned role names the preset", async () => {
    mockFetch({ config: { defaultModel: "@validate" }, roles: () => rolesBody({ active: "Free" }) });
    render(<SettingsPanel availableModels={MODELS as any} />);
    const notice = await screen.findByTestId("default-model-dangling");
    expect(notice.textContent).toContain("@validate");
    expect(notice.textContent).toContain("Free");
    expect(screen.queryByTestId("default-model-follows")).toBeNull();
  });

  it("F4 live group active → still no follow hint", async () => {
    mockFetch({ config: { defaultModel: "@planning" }, roles: () => rolesBody({ active: null }) });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    await screen.findByTestId("model-trigger-role-ref");
    expect(screen.queryByTestId("default-model-follows")).toBeNull();
  });

  // extract-roles-from-core P5: the page follows the alias registry (provider `subscribe`), not a
  // core `/api/roles` re-read after the pick.
  it("F5 converges after a Default model pick when the provider reports a change (no /api/roles read)", async () => {
    const m = mockFetch({ config: { defaultModel: "anthropic/claude-opus-5-5" } });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    await pickRole("coding");
    await act(async () => m.provider?.set(aliasMapFromRows(rolesBody({ coding: "anthropic/claude-sonnet-5-5" }).data[0].roles)));
    const trigger = await screen.findByTestId("model-trigger-role-ref");
    await waitFor(() => expect(trigger.textContent).toContain("claude-sonnet-5-5"));
    expect(m.rolesCalls()).toBe(0);
  });

  const pickLevel = async (level: string) => {
    await openPicker();
    fireEvent.click(screen.getByTestId("model-level-group").querySelector(`[data-level='${level}']`)!);
    await act(async () => {});
  };

  it("F6 role-derived level shows `role` tag on the selector; a pick overrides without a tag", async () => {
    const m = mockFetch({ config: { defaultModel: "@planning", defaultThinkingLevel: "" } });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await ready();
    await waitFor(() => expect(screen.getByTestId("model-chip-level").textContent).toContain("high"));
    expect(screen.getByTestId("thinking-tag").textContent).toBe("role");
    expect(screen.queryByTestId("thinking-level-selector")).toBeNull();
    await pickLevel("low");
    expect(screen.queryByTestId("thinking-tag")).toBeNull();
    await save();
    await waitFor(() => expect(m.puts).toHaveLength(1));
    expect(m.puts[0]).toEqual({ defaultThinkingLevel: "low" });
  });

  it("F6 unknown level → no level shown (not off), still selectable", async () => {
    const m = mockFetch({ config: { defaultModel: "@validate", defaultThinkingLevel: "" } });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await screen.findByTestId("default-model-dangling");
    expect(screen.queryByTestId("model-chip-level")).toBeNull();
    expect(screen.getByTestId("model-selector-button").textContent).not.toContain("off");
    await pickLevel("low");
    await save();
    await waitFor(() => expect(m.puts).toHaveLength(1));
    expect(m.puts[0]).toEqual({ defaultThinkingLevel: "low" });
  });

  it("F7 unresolved-role mirror skip → dangling notice only", async () => {
    mockFetch({
      config: { defaultModel: "@validate", defaultThinkingLevel: "" },
      put: { success: true, piMirror: { ok: true, skipped: "unresolved-role" } },
    });
    render(<SettingsPanel availableModels={MODELS as any} />);
    await screen.findByTestId("default-model-dangling");
    await pickLevel("low");
    await save();
    await screen.findByTestId("settings-saved");
    expect(screen.getByTestId("default-model-dangling")).toBeTruthy();
    expect(screen.queryByTestId("default-model-pi-mirror-skipped")).toBeNull();
  });
});

// Banners dock into Settings; the Add-ons strip sits between the Save Bar and the docked lines.
// See change: addons-queue-strip-and-result-banners (test-plan #F4, #F5, #F10, #F11).
describe("SettingsPanel banner dock", () => {
  const banner = (text: string, over: Partial<StackEntryInput> = {}): StackEntryInput => ({
    owner: "t",
    variant: "info",
    text,
    durationMs: 0,
    onDismiss: () => {},
    ...over,
  });
  const endedRun = {
    id: "run-1",
    phase: "ended",
    endId: "aaaaaaaa-1",
    total: 2,
    finished: 2,
    succeeded: 2,
    succeededActions: ["install"],
    failed: [],
    failedCount: 0,
    current: null,
  };
  const queueFrame = () =>
    window.dispatchEvent(
      new CustomEvent("pi-package-event", {
        detail: {
          type: "package_queue_state",
          running: null,
          queued: [],
          run: endedRun,
          reloadOffer: { endId: "aaaaaaaa-1", packages: true, piCore: false },
        },
      }),
    );

  beforeEach(() => {
    vi.restoreAllMocks();
    notificationStack.__resetForTests();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    window.localStorage.clear();
    setPath("/settings/general");
  });
  afterEach(() => {
    cleanup();
    notificationStack.__resetForTests();
    vi.unstubAllGlobals();
  });

  it("F4: two banners dock while Settings is mounted, and float again in order after it unmounts", async () => {
    global.fetch = mockFetchConfig();
    notificationStack.push(banner("first"));
    notificationStack.push(banner("second"));
    render(<NotificationStackHost />);
    expect(screen.getAllByTestId("notification-item")).toHaveLength(2);
    const panel = render(<SettingsPanel />);
    await screen.findByTestId("settings-content");
    const dock = screen.getByTestId("notification-dock");
    expect(within(dock).getAllByTestId("notification-line").map((l) => l.textContent)).toEqual([
      expect.stringContaining("first"),
      expect.stringContaining("second"),
    ]);
    expect(screen.queryByTestId("notification-stack")).toBeNull();
    expect(screen.queryAllByTestId("notification-item")).toHaveLength(0);
    panel.unmount();
    expect(screen.getAllByTestId("notification-item").map((l) => l.textContent)).toEqual([
      expect.stringContaining("first"),
      expect.stringContaining("second"),
    ]);
  });

  it("F5: the phone page list (/settings) docks banners under the list; none float", async () => {
    global.fetch = mockFetchConfig();
    vi.stubGlobal(
      "matchMedia",
      (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }),
    );
    setPath("/settings");
    render(<NotificationStackHost />);
    render(<SettingsPanel />);
    await waitFor(() => expect(screen.getByTestId("notification-dock")).toBeTruthy());
    expect(screen.queryByTestId("settings-content")).toBeNull();
    act(() => {
      notificationStack.push(banner("Session docs-refresh started"));
    });
    expect(within(screen.getByTestId("notification-dock")).getByTestId("notification-line").textContent).toContain("Session docs-refresh started");
    expect(screen.queryByTestId("notification-stack")).toBeNull();
  });

  it("F10: an open reload question shows in the strip on Add-ons and docks as pkg-run elsewhere", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/add-ons");
    render(<NotificationStackHost />);
    render(<PackageRunBannerHost />);
    act(() => queueFrame());
    const panel = render(<SettingsPanel />);
    const strip = await screen.findByTestId("addons-queue-strip");
    expect(strip.textContent).toContain("2 done · Reload all sessions?");
    const dock = screen.getByTestId("notification-dock");
    expect(within(dock).queryAllByTestId("notification-line")).toHaveLength(0);
    panel.unmount();
    cleanup();

    setPath("/settings/appearance");
    render(<NotificationStackHost />);
    render(<PackageRunBannerHost />);
    act(() => queueFrame());
    render(<SettingsPanel />);
    await screen.findByTestId("settings-content");
    expect(screen.queryByTestId("addons-queue-strip")).toBeNull();
    const line = within(screen.getByTestId("notification-dock")).getByTestId("notification-line");
    expect(line.textContent).toContain("Installed 2 add-ons. Reload all sessions?");
  });

  it("F11: docked lines are one polite live region, errors are alerts, the strip is a separate status", async () => {
    global.fetch = mockFetchConfig();
    setPath("/settings/add-ons");
    notificationStack.push(banner("fyi"));
    notificationStack.push(banner("boom", { variant: "error" }));
    render(<NotificationStackHost />);
    act(() => queueFrame());
    render(<SettingsPanel />);
    const strip = await screen.findByTestId("addons-queue-strip");
    const dock = screen.getByTestId("notification-dock");
    expect(dock.getAttribute("aria-live")).toBe("polite");
    expect(within(dock).getByRole("alert").textContent).toContain("boom");
    expect(strip.getAttribute("role")).toBe("status");
    expect(dock.contains(strip)).toBe(false);
  });
});
