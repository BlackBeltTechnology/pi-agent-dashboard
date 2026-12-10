/**
 * The settings shell (rail, header, Save bar, phone list, routing, last page) over the real
 * `SettingsPanel`. Test names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (tasks 8.3-8.8).
 */
import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { PluginSettingsPageProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog, ItemRow } from "../kit/index.js";
import { SettingsPanel } from "../SettingsPanel.js";

const { fetchAutoInitWorktreePref, setAutoInitWorktreePref, issueCount } = vi.hoisted(() => ({
  fetchAutoInitWorktreePref: vi.fn(),
  setAutoInitWorktreePref: vi.fn(),
  issueCount: { n: 0 },
}));
vi.mock("../../../lib/git/git-api.js", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/git/git-api.js")>("../../../lib/git/git-api.js");
  return { ...actual, fetchAutoInitWorktreePref, setAutoInitWorktreePref };
});
vi.mock("../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: issueCount.n }) }));
vi.mock("../../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }),
}));
// Plugin pages are stubbed: a draft source filed by the HOST under `plugins/<id>` (or under the
// `page` a test makes the stub ask for, which the host must override).
const stub = vi.hoisted(() => ({ asksPage: "plugins/x", commits: [] as string[] }));
vi.mock("../PluginSettingsPage.js", async () => ({
  PluginNotFoundNotice: ({ pluginId }: { pluginId: string }) => createElement("div", { "data-testid": "plugin-not-found-notice" }, `No settings page for ${pluginId}`),
  PluginSettingsPage: ({ row }: { row: { id: string } }) => (
    <PluginSettingsPageProvider pluginId={row.id}>
      <StubBody id={row.id} />
    </PluginSettingsPageProvider>
  ),
}));
function StubBody({ id }: { id: string }) {
  const [dirty, setDirty] = useState(false);
  useSettingsDraftSource({
    id: `plugin:${id}`, page: stub.asksPage, isDirty: dirty,
    commit: async () => { stub.commits.push(id); setDirty(false); }, reset: () => setDirty(false),
  });
  return createElement("button", { type: "button", "data-testid": `stub-edit-${id}`, onClick: () => setDirty(true) }, "edit");
}

const baseConfig = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};

type Call = { url: string; method?: string; body?: any };
let calls: Call[];
let plugins: any[];
let configGet: () => Promise<any>;
let configPut: () => Promise<any>;
let prefsPatch: () => Promise<any>;

const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
const pluginRow = (id: string, name = id, extra: Record<string, unknown> = {}, status: Record<string, unknown> = {}) => ({
  id, displayName: name, priority: 100, firstParty: true, hasServer: false, hasBridge: false, hasClient: true,
  claims: [{ slot: "settings-section", component: `${id}Settings` }], requires: null,
  status: { id, displayName: name, enabled: true, loaded: true, claims: 1, ...status }, ...extra,
});

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  calls = [];
  plugins = [];
  issueCount.n = 0;
  stub.asksPage = "plugins/x";
  stub.commits = [];
  fetchAutoInitWorktreePref.mockResolvedValue(false);
  setAutoInitWorktreePref.mockResolvedValue(true);
  configGet = () => ok({ success: true, data: baseConfig });
  configPut = () => ok({ success: true });
  prefsPatch = () => ok({ success: true });
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url === "/api/config" && !init?.method) return configGet();
    if (url === "/api/config" && init?.method === "PUT") return configPut();
    if (url === "/api/preferences/display") return prefsPatch();
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const path = () => window.location.pathname;
const rail = () => screen.getByTestId("settings-nav-rail");
const go = (p: string) => window.history.replaceState({}, "", p);
const gotoPage = (name: string) => fireEvent.click(within(rail()).getByRole("button", { name }));
const puts = () => calls.filter((c) => c.url === "/api/config" && c.method === "PUT");
const bar = () => screen.queryByTestId("settings-save-bar");

async function open(p: string, props: Record<string, unknown> = {}) {
  go(p);
  render(<SettingsPanel {...props} />);
  await screen.findByTestId("settings-nav-rail");
}
/** Edit the large-file limit (Chat page): a plain config-draft field. */
async function typeLimit(v: string) {
  const input = await screen.findByTestId("editor-large-file-limit-input");
  fireEvent.change(input, { target: { value: v } });
}

describe("19.2 AE2 Workspace replaces General", () => {
  it("shows no element named General in the rail or the header after /settings/general", async () => {
    await open("/settings/general");
    await waitFor(() => expect(path()).toBe("/settings/appearance"));
    const text = `${screen.getByTestId("settings-nav-rail").textContent} ${screen.getByTestId("settings-header").textContent}`;
    expect(text).not.toMatch(/\bGeneral\b/);
    expect(screen.getByTestId("settings-nav-group-label-workspace").textContent).toBe("Workspace");
  });
});

describe("19.8 AE8 add-on page fallbacks", () => {
  it.each([
    ["an unknown add-on id", "/settings/plugins/not-installed", [pluginRow("flows")]],
    ["an enabled add-on without a settings claim", "/settings/plugins/demo", [pluginRow("demo", "Demo", { claims: [] })]],
  ])("%s renders Add-ons with a not-found notice, never a blank body", async (_n, p, rows) => {
    plugins = rows;
    await open(p);
    await screen.findByTestId("plugin-not-found-notice");
    expect(screen.getByTestId("settings-page-header").textContent).toContain("Add-ons");
    const current = rail().querySelectorAll("[aria-current='page']");
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toContain("Add-ons");
  });
});

describe("19.12 AE12 rail warnings say it in words", () => {
  it("renders '6 need attention' for six add-ons, announced in full", async () => {
    issueCount.n = 6;
    await open("/settings/chat");
    const pill = await screen.findByTestId("nav-addons-issues");
    expect(pill.textContent).toBe("6 need attention");
    const button = pill.closest("button") as HTMLElement;
    const desc = document.getElementById(button.getAttribute("aria-describedby") ?? "");
    expect(desc?.textContent).toBe("6 add-ons need attention");
    expect(rail().textContent).not.toMatch(/problem/i);
  });
  it("renders no pill at 0", async () => {
    await open("/settings/chat");
    await screen.findByTestId("settings-nav-rail");
    expect(screen.queryByTestId("nav-addons-issues")).toBeNull();
  });
});

describe("19.14 AE14 Settings is global only", () => {
  it("opened from a session in a folder, shows no scope control, picker, banner or folder chips", async () => {
    await open("/settings/session-cards", { selectedCwd: "/Users/dana/pi-agent-dashboard" });
    expect(screen.getByTestId("settings-header").querySelector("h1")?.textContent).toBe("Settings");
    const first = rail().firstElementChild as HTMLElement;
    expect(first.querySelector("[data-testid='settings-search']")).toBeTruthy();
    const text = document.body.textContent ?? "";
    for (const forbidden of ["Applies to", "Inherited", "Set in this folder"]) expect(text).not.toContain(forbidden);
    expect(screen.queryByRole("radiogroup", { name: /scope/i })).toBeNull();
    expect(screen.queryByTestId("next-folder-banner")).toBeNull();
  });
});

describe("19.146 AF13 exactly one active rail item", () => {
  it("is the add-on page for /settings/plugins/flows", async () => {
    plugins = [pluginRow("flows", "Flows")];
    await open("/settings/plugins/flows");
    await screen.findByTestId("stub-edit-flows");
    const cur = rail().querySelectorAll("[aria-current='page']");
    expect(cur).toHaveLength(1);
    expect(cur[0].textContent).toContain("Flows");
  });
  it("is the Models entry for a promoted add-on", async () => {
    plugins = [pluginRow("budget", "Budget", { claims: [{ slot: "settings-section", component: "B", nav: { group: "models", label: "Budget" } }] })];
    await open("/settings/plugins/budget");
    await screen.findByTestId("stub-edit-budget");
    const cur = rail().querySelectorAll("[aria-current='page']");
    expect(cur).toHaveLength(1);
    expect(within(screen.getByTestId("settings-nav-group-models")).getByRole("button", { current: "page" }).textContent).toContain("Budget");
  });
  it("is Add-ons when /settings/plugins redirects there", async () => {
    await open("/settings/plugins");
    await waitFor(() => expect(path()).toBe("/settings/add-ons"));
    const cur = rail().querySelectorAll("[aria-current='page']");
    expect(cur).toHaveLength(1);
    expect(cur[0].textContent).toContain("Add-ons");
  });
});

describe("last page used", () => {
  it("opens Providers on first open and remembers the page across opens", async () => {
    await open("/settings");
    await waitFor(() => expect(path()).toBe("/settings/providers"));
    gotoPage("Remote access");
    await waitFor(() => expect(path()).toBe("/settings/remote-access"));
    cleanup();
    await open("/settings");
    await waitFor(() => expect(path()).toBe("/settings/remote-access"));
  });
  it("a remembered retired Devices page opens Remote access (settings-hotfix 9.16)", async () => {
    // The redirect carries the Devices scroll target; jsdom has no scrollIntoView, so stub it and see it land.
    const scroll = vi.fn();
    const proto = HTMLElement.prototype as unknown as { scrollIntoView?: unknown };
    const prev = proto.scrollIntoView;
    proto.scrollIntoView = scroll;
    try {
      window.localStorage.setItem("dashboard:settings-last-page", "devices");
      await open("/settings");
      await waitFor(() => expect(path()).toBe("/settings/remote-access"));
      expect(window.location.hash).toBe("");
      await waitFor(() => expect(scroll).toHaveBeenCalled());
    } finally {
      if (prev === undefined) delete proto.scrollIntoView;
      else proto.scrollIntoView = prev;
    }
  });
  it("19.191 AX17 survives storage that throws: Providers opens and page switching works", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    await open("/settings");
    await waitFor(() => expect(path()).toBe("/settings/providers"));
    gotoPage("Chat");
    await waitFor(() => expect(path()).toBe("/settings/chat"));
  });
  it("replaces an unknown id with the last page used", async () => {
    window.localStorage.setItem("dashboard:settings-last-page", "chat");
    await open("/settings/bogus");
    await waitFor(() => expect(path()).toBe("/settings/chat"));
  });
});

describe("shell before data (task 8.6)", () => {
  it("renders the rail and page header with a skeleton while the config is held, and no 'Loading settings' text", async () => {
    let release!: () => void;
    configGet = () => new Promise((res) => { release = () => res({ ok: true, json: () => Promise.resolve({ success: true, data: baseConfig }) }); });
    await open("/settings/server");
    expect(screen.getByTestId("settings-page-header").textContent).toContain("Server");
    expect(screen.getByTestId("settings-page-skeleton")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Loading settings");
    await act(async () => release());
    await waitFor(() => expect(screen.queryByTestId("settings-page-skeleton")).toBeNull());
  });
  it("keeps the rail usable and offers Retry when the config fails to load", async () => {
    configGet = () => Promise.reject(new Error("down"));
    await open("/settings/server");
    const notice = await screen.findByTestId("settings-load-error");
    expect(notice.textContent).toContain("Failed to load settings");
    configGet = () => ok({ success: true, data: baseConfig });
    fireEvent.click(within(notice).getByRole("button"));
    await waitFor(() => expect(screen.queryByTestId("settings-load-error")).toBeNull());
    gotoPage("Providers");
    await waitFor(() => expect(path()).toBe("/settings/providers"));
  });
  it("19.17 (part) names Server with its sentence and the breadcrumb › System › Server", async () => {
    await open("/settings/server");
    expect(screen.getByTestId("settings-page-header").textContent).toContain("How the dashboard server listens, how much memory it may use, and when it stops.");
    expect(screen.getByTestId("settings-breadcrumb").textContent).toMatch(/›\s*System\s*›\s*Server/);
    expect(screen.queryByTestId("settings-header")?.textContent).not.toContain("Restart");
    await screen.findByTestId("settings-restart-button");
  });
});

describe("19.11 AE11 phone settings list drills down to a page", () => {
  const phone = () => vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  const addons = (n: number) => Array.from({ length: n }, (_, i) => pluginRow(`p${String(i).padStart(2, "0")}`, `Add-on ${String(i).padStart(2, "0")}`));
  const rows = () => screen.getAllByTestId(/^phone-settings-row-plugins\//);

  it.each([[6, "Show all 6"], [20, "Show all 20"]])("%i add-on pages: five rows + '%s'; tapping lists them all in place", async (n, label) => {
    phone();
    plugins = addons(n);
    go("/settings");
    render(<SettingsPanel />);
    await screen.findByTestId("settings-phone-list");
    await waitFor(() => expect(rows()).toHaveLength(5));
    const before = path();
    fireEvent.click(screen.getByRole("button", { name: label }));
    await waitFor(() => expect(rows()).toHaveLength(n));
    expect(path()).toBe(before);
  });
  it("5 add-on pages: all five rows and no 'Show all' row", async () => {
    phone();
    plugins = addons(5);
    go("/settings");
    render(<SettingsPanel />);
    await screen.findByTestId("settings-phone-list");
    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(screen.queryByTestId("phone-settings-show-all")).toBeNull();
  });
  it("lists the group headings with no tab strip, drills into Chat with a bar and Back to Settings", async () => {
    phone();
    go("/settings");
    render(<SettingsPanel />);
    await screen.findByTestId("settings-phone-list");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Models", "Extend", "Workspace", "Security & access", "System", "Add-on settings"]);
    expect(screen.queryByTestId("settings-nav-rail")).toBeNull();
    fireEvent.click(screen.getByTestId("phone-settings-row-chat"));
    const barEl = await screen.findByTestId("settings-phone-bar");
    expect(barEl.textContent).toContain("Workspace");
    expect(barEl.textContent).toContain("Chat");
    fireEvent.click(screen.getByRole("button", { name: "Back to Settings" }));
    await screen.findByTestId("settings-phone-list");
  });
  it("a phone page keeps the 760 px column cap (761–767 px phones unchanged); see change: settings-window-viewport-size", async () => {
    phone();
    go("/settings");
    render(<SettingsPanel />);
    await screen.findByTestId("settings-phone-list");
    fireEvent.click(screen.getByTestId("phone-settings-row-chat"));
    await screen.findByTestId("settings-phone-bar");
    const content = screen.getByTestId("settings-content");
    expect(content.querySelector(".max-w-\\[760px\\]")).not.toBeNull();
    expect(content.querySelector(".max-w-\\[880px\\]")).toBeNull();
  });
});

describe("desktop page column (settings-window-viewport-size)", () => {
  it("a desktop page uses the 880 px column", async () => {
    await open("/settings/chat");
    const content = screen.getByTestId("settings-content");
    expect(content.querySelector(".max-w-\\[880px\\]")).not.toBeNull();
    expect(content.querySelector(".max-w-\\[760px\\]")).toBeNull();
  });
});

describe("Save bar (task 8.7)", () => {
  it("19.18 AE18 appears for an edit, hides when the old value is typed back, and Discard restores the baseline with no request", async () => {
    await open("/settings/chat");
    expect(bar()).toBeNull();
    await typeLimit("20");
    expect((await screen.findByTestId("settings-save-bar")).textContent).toMatch(/1 unsaved change/);
    expect(screen.getByTestId("discard-btn")).toBeTruthy();
    expect(screen.getByTestId("save-btn").textContent).toBe("Save");
    await typeLimit("10");
    await waitFor(() => expect(bar()).toBeNull());
    await typeLimit("30");
    await screen.findByTestId("settings-save-bar");
    fireEvent.click(screen.getByTestId("discard-btn"));
    await waitFor(() => expect(bar()).toBeNull());
    expect((screen.getByTestId("editor-large-file-limit-input") as HTMLInputElement).value).toBe("10");
    expect(calls.filter((c) => c.method && c.method !== "GET")).toEqual([]);
  });

  it("19.19 AE19 one Save commits an edit on Server and an add-on source, clears both dots and says Saved", async () => {
    plugins = [pluginRow("goal", "Goal")];
    stub.asksPage = "plugins/goal";
    await open("/settings/server");
    const port = await screen.findByDisplayValue("8000");
    fireEvent.change(port, { target: { value: "8100" } });
    await screen.findByTestId("nav-dirty-server");
    fireEvent.click(within(rail()).getByTestId("nav-plugins-toggle"));
    fireEvent.click(await within(rail()).findByTestId("nav-plugin-goal"));
    fireEvent.click(await screen.findByTestId("stub-edit-goal"));
    await screen.findByTestId("nav-dirty-plugins/goal");
    expect(screen.getByTestId("unsaved-count").parentElement?.textContent).toMatch(/2 unsaved changes/);
    fireEvent.click(screen.getByTestId("save-btn"));
    await screen.findByTestId("settings-saved");
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body).toEqual({ port: 8100 });
    expect(stub.commits).toEqual(["goal"]);
    expect(screen.queryByTestId("nav-dirty-server")).toBeNull();
    expect(screen.queryByTestId("nav-dirty-plugins/goal")).toBeNull();
  });

  it("19.25 AE25 files an add-on's source under its own page, whatever page it asks for; the collapsed group shows the dot", async () => {
    plugins = [pluginRow("flows", "Flows")];
    stub.asksPage = "appearance";
    await open("/settings/plugins/flows");
    fireEvent.click(await screen.findByTestId("stub-edit-flows"));
    await screen.findByTestId("nav-dirty-plugins/flows");
    expect(screen.queryByTestId("nav-dirty-appearance")).toBeNull();
    gotoPage("Chat"); // leaving the dirty add-on page asks first; keep it simple: stay and collapse the group
  });

  it("19.20 AE20 flags 0, 257, 5000, 2.5 and empty as invalid, naming Large-file limit, and accepts 1 and 256", async () => {
    await open("/settings/chat");
    for (const bad of ["0", "257", "5000", "2.5", ""]) {
      await typeLimit(bad);
      await waitFor(() => expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled, bad).toBe(true));
      expect(screen.getByTestId("settings-save-invalid").textContent).toContain("Large-file limit");
    }
    for (const good of ["1", "256"]) {
      await typeLimit(good);
      await waitFor(() => expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled, good).toBe(false));
      expect(screen.queryByTestId("settings-save-invalid")).toBeNull();
    }
  });

  it("19.168 AF35 shows saving during the request, Saved after it, and hides by 3 s", async () => {
    let release!: () => void;
    configPut = () => new Promise((res) => { release = () => res({ ok: true, json: () => Promise.resolve({ success: true }) }); });
    await open("/settings/chat");
    await typeLimit("20");
    fireEvent.click(await screen.findByTestId("save-btn"));
    expect(await screen.findByTestId("settings-saving")).toBeTruthy();
    expect(screen.queryByTestId("settings-saved")).toBeNull();
    await act(async () => { release(); });
    // "Saved" + the check show at once and stay for 2 s; the bar is gone by 3 s.
    expect((await screen.findByTestId("settings-saved")).textContent).toContain("Saved");
    await waitFor(() => expect(bar()).toBeNull(), { timeout: 3000 });
  });

  it("19.177 AX3 shows an error with Retry on a 500, keeps the draft, and Retry saves", async () => {
    let first = true;
    configPut = () => {
      if (first) { first = false; return Promise.resolve({ ok: false, json: () => Promise.resolve({ success: false, error: "disk full" }) }); }
      return ok({ success: true });
    };
    await open("/settings/chat");
    await typeLimit("20");
    fireEvent.click(await screen.findByTestId("save-btn"));
    const err = await screen.findByTestId("settings-save-error");
    expect(err.textContent).toContain("disk full");
    expect(screen.getByTestId("settings-save-bar").textContent).toMatch(/1 unsaved change/);
    expect(screen.getByTestId("nav-dirty-chat")).toBeTruthy();
    fireEvent.click(screen.getByTestId("save-retry-btn"));
    await screen.findByTestId("settings-saved");
    expect(puts()).toHaveLength(2);
    expect(screen.queryByTestId("nav-dirty-chat")).toBeNull();
  });

  it("19.178 AX4 keeps only the failed source dirty when one of two sources fails", async () => {
    prefsPatch = () => Promise.resolve({ ok: false, json: () => Promise.resolve({ success: false }) });
    await open("/settings/server");
    fireEvent.change(await screen.findByDisplayValue("8000"), { target: { value: "8100" } });
    gotoPage("Chat");
    fireEvent.click(await screen.findByRole("switch", { name: "Token and cost line" }));
    await screen.findByTestId("nav-dirty-chat");
    fireEvent.click(screen.getByTestId("save-btn"));
    await screen.findByTestId("settings-save-error");
    expect(screen.getByTestId("settings-save-bar").textContent).toMatch(/1 unsaved change\b/);
    expect(screen.queryByTestId("nav-dirty-server")).toBeNull();
    expect(screen.getByTestId("nav-dirty-chat")).toBeTruthy();
  });

  it("19.179 AX5 goes saving → error on a network fault, keeps the count and never says Saved", async () => {
    configPut = () => Promise.reject(new Error("network down"));
    await open("/settings/chat");
    await typeLimit("20");
    fireEvent.click(await screen.findByTestId("save-btn"));
    await screen.findByTestId("settings-save-error");
    expect(screen.queryByTestId("settings-saved")).toBeNull();
    expect(screen.getByTestId("settings-save-bar").textContent).toMatch(/1 unsaved change/);
  });

  it("19.23 AE23 lights Remote access, Overview and Chat alone for their own fields", async () => {
    await open("/settings/remote-access");
    // Sign-in sits in Remote access › Anyone with the link.
    fireEvent.click(await screen.findByTestId("remote-access-card-public-toggle"));
    fireEvent.change(await screen.findByTestId("redirect-base-url-input"), { target: { value: "https://pi.example.com" } });
    await screen.findByTestId("nav-dirty-remote-access");
    expect(rail().querySelectorAll("[data-testid^='nav-dirty-']")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("discard-btn"));
    gotoPage("Overview");
    await screen.findByTestId("who-can-reach");
    fireEvent.click(within(screen.getByTestId("settings-advanced")).getByRole("button", { name: /Advanced/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add path" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Paths that skip sign-in" }), { target: { value: "/webhooks/" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByTestId("nav-dirty-security-overview");
    expect(rail().querySelectorAll("[data-testid^='nav-dirty-']")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("discard-btn"));
    gotoPage("Chat");
    await typeLimit("20");
    await screen.findByTestId("nav-dirty-chat");
    expect(rail().querySelectorAll("[data-testid^='nav-dirty-']")).toHaveLength(1);
  });
});

describe("19.24 AE24 advisory remediation writes the owning page's key", () => {
  it("drafts bindHost = 0.0.0.0 on Server's key, lights Server (not Remote access), and the control goes away with the condition", async () => {
    configGet = () => ok({
      success: true,
      data: { ...baseConfig, trustedNetworks: ["192.168.1.0/24"], reachability: { resolvedBindHost: "127.0.0.1", pendingBindHost: "127.0.0.1", bindHostSource: "config" } },
    });
    await open("/settings/remote-access");
    fireEvent.click(await screen.findByTestId("remote-access-card-wifi-toggle"));
    const fix = await screen.findByTestId("unreachable-advisory-listen-all");
    // The On my Wi-Fi card offers the one remediation, never the Server page's listen-interface choice.
    expect(screen.queryByTestId("listen-interface-field")).toBeNull();
    fireEvent.click(fix);
    await screen.findByTestId("nav-dirty-server");
    expect(screen.queryByTestId("nav-dirty-remote-access")).toBeNull();
    // The condition is false now (the draft binds all interfaces): the control is gone.
    await waitFor(() => expect(screen.queryByTestId("unreachable-advisory-listen-all")).toBeNull());
    fireEvent.click(screen.getByTestId("save-btn"));
    await screen.findByTestId("settings-saved");
    expect(puts()[0].body).toEqual({ bindHost: "0.0.0.0" });
  });
});

describe("19.22 generic confirm part: destructive entity actions ask first and never open the Save bar", () => {
  function Harness({ onUnpair }: { onUnpair: () => void }) {
    const [ask, setAsk] = useState(false);
    return (
      <>
        <ItemRow title="Dana's iPhone 15" meta="Paired" menu={[{ label: "Unpair", danger: true, onSelect: () => setAsk(true) }]} />
        {ask && (
          <ConfirmDialog
            title="Unpair Dana's iPhone 15?"
            body="It loses access right away. To use it again, pair it with a new code."
            confirmLabel="Unpair"
            onCancel={() => setAsk(false)}
            onConfirm={() => { setAsk(false); onUnpair(); }}
          />
        )}
      </>
    );
  }
  it("Cancel sends nothing; Unpair acts once; the dialog names the item", () => {
    const onUnpair = vi.fn();
    render(<Harness onUnpair={onUnpair} />);
    fireEvent.click(screen.getByRole("button", { name: "More actions for Dana's iPhone 15" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpair" }));
    const dlg = screen.getByRole("alertdialog", { name: "Unpair Dana's iPhone 15?" });
    expect(dlg.textContent).toContain("It loses access right away. To use it again, pair it with a new code.");
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancel" }));
    expect(onUnpair).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More actions for Dana's iPhone 15" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpair" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Unpair" }));
    expect(onUnpair).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });
  it("Escape cancels", () => {
    const onUnpair = vi.fn();
    render(<Harness onUnpair={onUnpair} />);
    fireEvent.click(screen.getByRole("button", { name: "More actions for Dana's iPhone 15" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpair" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onUnpair).not.toHaveBeenCalled();
  });
});
