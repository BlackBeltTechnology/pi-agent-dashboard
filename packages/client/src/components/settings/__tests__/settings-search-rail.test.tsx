/**
 * Settings search in the rail: the combobox, grouped results, the field jump + pulse, Esc/Clear,
 * the no-result state, Folder settings scope, the unsaved-changes guard and the ARIA contract.
 * The component tests run a small harness (real `RailSearch` + `useFieldJump` + kit `Row`/`Advanced`);
 * the guard tests run the real `SettingsPanel`. Test names carry the tasks.md scenario id.
 * See change: redesign-settings-ux-and-onboarding (tasks 9.1, 9.2).
 */
import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { PluginSettingsPageProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { baseConfig as raBaseConfig, mockApi } from "../../remote-access/__tests__/harness.js";
import { Advanced, Row } from "../kit/index.js";
import { FOLDER_SETTINGS_PAGES } from "../pages/folder-registry.js";
import { SETTINGS_GROUPS, SETTINGS_PAGES } from "../pages/registry.js";
import { SettingsPanel } from "../SettingsPanel.js";
import { folderSearchPages, settingsSearchPages } from "../search/search-pages.js";
import { pluginSearchEntries, SEARCH_ENTRIES } from "../search/settings-index-data.js";
import { type SearchHit, searchSettings } from "../search/settings-search.js";
import { type PendingJump, useFieldJump } from "../search/use-field-jump.js";
import { RailSearch } from "../shell/RailSearchBox.js";
import type { RailModel } from "../shell/rail-model.js";

const railModel = (): RailModel => ({
  groups: SETTINGS_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    items: SETTINGS_PAGES.filter((p) => p.group === g.id).map((p) => ({ key: p.id, path: `/settings/${p.id}`, label: p.label, icon: p.icon })),
  })),
  addons: { label: "Add-on settings", items: [] },
});

/** A rail + a fake Remote access page: a plain field and a collapsed way-in card that declares the fields it holds (`data-reveals`). */
function FakeWifiCard() {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" data-testid="remote-access-card-wifi-toggle" aria-expanded={open} data-reveals={open ? undefined : "trust-mode legacy-toggle trusted-networks bind-hosts"} onClick={() => setOpen(!open)}>On my Wi-Fi</button>
      {open && <Row testId="trusted-networks" label="Hosts that skip sign-in" />}
    </div>
  );
}

function Harness({ scope = "global", changedKeys, onClose, initialPage = "chat" }: { scope?: "global" | "folder"; changedKeys?: Set<string>; onClose?: () => void; initialPage?: string }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(initialPage);
  const [jump, setJump] = useState<PendingJump | null>(null);
  const pages = scope === "folder" ? folderSearchPages(FOLDER_SETTINGS_PAGES, (p) => `/folder/x/settings/${p}`) : settingsSearchPages(railModel());
  const hits = query.trim() ? searchSettings(query, pages, { changedKeys }) : [];
  const done = useCallback(() => setJump(null), []);
  useFieldJump(jump, page, done);
  const pick = (h: SearchHit) => {
    setQuery("");
    setJump(h.field ? { pageKey: h.pageKey, field: h.field } : null);
    setPage(h.pageKey);
  };
  return (
    <div onKeyDown={(e) => { if (e.key === "Escape") onClose?.(); }}>
      <button type="button" data-testid="a-switch" role="switch" aria-checked="false">sw</button>
      <input data-testid="a-text" />
      <textarea data-testid="a-area" />
      <select data-testid="a-select"><option>x</option></select>
      <nav data-testid="rail">
        <RailSearch query={query} onQueryChange={setQuery} hits={hits} onPick={pick} />
        {!query.trim() && <div data-testid="page-list">page list</div>}
      </nav>
      <div data-testid="settings-content" data-page={page}>
        {page === "remote-access" && (
          <>
            <Row testId="tunnel" label="Reachable by link" help="x" />
            <FakeWifiCard />
          </>
        )}
        {page === "sessions" && (
          <Advanced count={1}>
            <Row testId="session-heap-max-old-space" label="Memory limit per session" />
          </Advanced>
        )}
      </div>
    </div>
  );
}
const box = () => screen.getByRole("combobox", { name: "Search settings" }) as HTMLInputElement;
const type = (v: string) => fireEvent.change(box(), { target: { value: v } });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("19.35 AE35 search box at the top of the rail", () => {
  it("is a combobox named and placeholdered 'Search settings'; hint while empty, Clear while it holds text", () => {
    render(<Harness />);
    expect(box().getAttribute("placeholder")).toBe("Search settings");
    expect(screen.getByTestId("rail").querySelector("kbd")?.textContent).toBe("/");
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    type("tunnel");
    expect(screen.getByRole("button", { name: "Clear search" })).toBeTruthy();
    expect(screen.getByTestId("rail").querySelector("kbd")).toBeNull();
  });
});

describe("19.36 AE36 keyboard shortcuts focus the search box", () => {
  const slash = (el: Element) => fireEvent.keyDown(el, { key: "/" });
  it("'/' on a switch focuses the empty box", () => {
    render(<Harness />);
    const sw = screen.getByTestId("a-switch");
    sw.focus();
    slash(sw);
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe("");
  });
  it.each(["a-text", "a-area", "a-select"])("'/' in %s leaves focus and is not prevented", (id) => {
    render(<Harness />);
    const el = screen.getByTestId(id);
    el.focus();
    const notPrevented = fireEvent.keyDown(el, { key: "/" });
    expect(notPrevented).toBe(true);
    expect(document.activeElement).toBe(el);
  });
  it.each([["metaKey"], ["ctrlKey"]])("%s+K focuses the box from a text field", (mod) => {
    render(<Harness />);
    const el = screen.getByTestId("a-text");
    el.focus();
    fireEvent.keyDown(el, { key: "k", [mod]: true });
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe("");
  });
});

describe("19.39 AE39 result rows explain the match", () => {
  it("shows the reason, the key chip and the changed dot", () => {
    render(<Harness changedKeys={new Set(["sessionHeap.maxOldSpaceMb"])} />);
    type("oom");
    const row = screen.getByTestId("search-hit-session-heap-max-old-space");
    expect(row.textContent).toContain("matches “oom”");
    expect(row.querySelector("code")?.textContent).toBe("sessionHeap.maxOldSpaceMb");
    expect(within(row).getByRole("img", { name: "Changed" })).toBeTruthy();
    expect(within(screen.getByTestId("search-hit-server-heap-max-old-space")).queryByRole("img", { name: "Changed" })).toBeNull();
  });
  it("marks the matched words", () => {
    render(<Harness />);
    type("context");
    expect(screen.getByTestId("search-hit-card-row-context-bar").querySelector("mark")?.textContent?.toLowerCase()).toBe("context");
  });
});

describe("19.40 AE40 picking a result opens the page and pulses the field", () => {
  it("Enter after ArrowDown, ArrowUp opens Remote access and pulses 'Reachable by link'; query empty, page list back", async () => {
    render(<Harness />);
    type("tunnel");
    expect(screen.queryByTestId("page-list")).toBeNull();
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    fireEvent.keyDown(box(), { key: "ArrowUp" });
    fireEvent.keyDown(box(), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("tunnel").getAttribute("data-flash")).toBe("true"));
    expect(screen.getByTestId("tunnel").className).toContain("motion-safe:animate-pulse");
    expect(screen.getByTestId("settings-content").getAttribute("data-page")).toBe("remote-access");
    expect(box().value).toBe("");
    expect(screen.getByTestId("page-list")).toBeTruthy();
  });
  it("a click on 'Hosts that skip sign-in' opens Remote access with On my Wi-Fi expanded and the field pulsing", async () => {
    render(<Harness />);
    type("bypassHosts");
    fireEvent.click(screen.getByTestId("search-hit-trusted-networks"));
    await waitFor(() => expect(screen.getByTestId("trusted-networks").getAttribute("data-flash")).toBe("true"));
    expect(screen.getByTestId("remote-access-card-wifi-toggle").getAttribute("aria-expanded")).toBe("true");
  });
  it("a click on a field inside a collapsed Advanced block still opens that block and pulses the field", async () => {
    render(<Harness />);
    type("oom");
    fireEvent.click(screen.getByTestId("search-hit-session-heap-max-old-space"));
    await waitFor(() => expect(screen.getByTestId("session-heap-max-old-space").getAttribute("data-flash")).toBe("true"));
    expect(screen.getByRole("button", { name: /Advanced/ }).getAttribute("aria-expanded")).toBe("true");
  });
  it("the pulse is removed after about 3 s", async () => {
    vi.useFakeTimers();
    render(<Harness initialPage="remote-access" />);
    type("tunnel");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(screen.getByTestId("tunnel").getAttribute("data-flash")).toBe("true");
    act(() => { vi.advanceTimersByTime(3100); });
    expect(screen.getByTestId("tunnel").getAttribute("data-flash")).toBeNull();
    expect(screen.getByTestId("tunnel").className).not.toContain("outline-2");
  });
});

describe("19.41 AE41 Esc and Clear restore the page list", () => {
  it("Esc with text clears and is not passed on; Clear keeps focus in the box; Esc in the empty box reaches the overlay", () => {
    const close = vi.fn();
    render(<Harness onClose={close} />);
    type("heap");
    box().focus();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(box().value).toBe("");
    expect(screen.getByTestId("page-list")).toBeTruthy();
    expect(close).not.toHaveBeenCalled();
    type("heap");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(box().value).toBe("");
    expect(document.activeElement).toBe(box());
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe("19.42 AE42 no-result state suggests words", () => {
  it("shows the miss, the hint line and the chips; a chip searches for its word", () => {
    render(<Harness />);
    type("zzz");
    expect(screen.getByTestId("settings-search-count").textContent).toBe("No settings match “zzz”");
    expect(screen.getByTestId("settings-search-empty").textContent).toContain("Try a shorter word or a setting name such as port.");
    for (const w of ["tunnel", "theme", "heap"]) expect(screen.getByRole("button", { name: w })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "tunnel" }));
    expect(box().value).toBe("tunnel");
    expect(screen.getByTestId("search-hit-tunnel")).toBeTruthy();
  });
});

describe("19.43 AE43 search in Folder settings", () => {
  it("lists only the folder's pages; 'heap' finds nothing", () => {
    render(<Harness scope="folder" />);
    type("card");
    const headings = Array.from(screen.getByRole("listbox").querySelectorAll("[role='group']")).map((g) => g.getAttribute("aria-label") ?? "");
    expect(headings.length).toBeGreaterThan(0);
    const labels = FOLDER_SETTINGS_PAGES.map((p) => `Folder settings › ${p.label}`);
    for (const h of headings) expect(labels).toContain(h);
    type("heap");
    expect(within(screen.getByTestId("rail")).queryByRole("option")).toBeNull();
    expect(screen.getByTestId("settings-search-empty")).toBeTruthy();
  });
});

describe("19.147 AF14 ARIA contract", () => {
  it("ArrowDown x2: expanded combobox controls the 'Matching settings' listbox, activedescendant is the 2nd option, live count", () => {
    render(<Harness />);
    type("tunnel"); // 3+ results
    const hits = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(hits.length).toBeGreaterThanOrEqual(3);
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(box().getAttribute("aria-expanded")).toBe("true");
    const list = screen.getByRole("listbox", { name: "Matching settings" });
    expect(box().getAttribute("aria-controls")).toBe(list.id);
    expect(box().getAttribute("aria-activedescendant")).toBe(hits[1].id);
    expect(hits[1].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(box().getAttribute("aria-activedescendant")).toBe(hits[2].id);
    const live = screen.getByTestId("settings-search-count");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe(`${hits.length} results`);
  });
  it("announces '1 result' for a single match", () => {
    render(<Harness />);
    type("bypassHosts");
    expect(screen.getByTestId("settings-search-count").textContent).toBe("1 result");
  });
});

// ── The real panel: navigation gating ─────────────────────────────────────────
const stub = vi.hoisted(() => ({ asksPage: "plugins/x" }));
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
  useSettingsDraftSource({ id: `plugin:${id}`, page: stub.asksPage, isDirty: dirty, commit: async () => setDirty(false), reset: () => setDirty(false) });
  return createElement("button", { type: "button", "data-testid": `stub-edit-${id}`, onClick: () => setDirty(true) }, "edit");
}
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(), revokeApiKey: vi.fn().mockResolvedValue(undefined), deleteApiKey: vi.fn().mockResolvedValue(undefined), refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }),
}));

const baseConfig = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
let plugins: unknown[] = [];
let calls: Array<{ url: string; method?: string }> = [];
const puts = () => calls.filter((c) => c.url === "/api/config" && c.method === "PUT");
const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
const pluginRow = (id: string, name: string) => ({
  id, displayName: name, priority: 100, firstParty: true, hasServer: false, hasBridge: false, hasClient: true,
  claims: [{ slot: "settings-section", component: `${id}Settings` }], requires: null,
  status: { id, displayName: name, enabled: true, loaded: true, claims: 1 },
});

describe("settings panel search", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    plugins = [];
    stub.asksPage = "plugins/x";
    calls = [];
    vi.stubGlobal("fetch", vi.fn((url: string, init?: { method?: string }) => {
      calls.push({ url, method: init?.method });
      if (url === "/api/config" && !init?.method) return ok({ success: true, data: baseConfig });
      if (url === "/api/config" && init?.method === "PUT") return ok({ success: true });
      if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
      if (url.endsWith("/api/plugins")) return ok({ success: true, plugins });
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());
  const openAt = async (p: string) => {
    window.history.replaceState({}, "", p);
    render(<SettingsPanel />);
    await screen.findByTestId("settings-nav-rail");
  };
  const searchBox = () => screen.getByTestId("settings-search") as HTMLInputElement;

  it("AE35: the rail starts with the search box, above the page list, with no scope switch", async () => {
    await openAt("/settings/chat");
    const rail = screen.getByTestId("settings-nav-rail");
    expect((rail.firstElementChild as HTMLElement).contains(searchBox())).toBe(true);
    expect(searchBox().getAttribute("role")).toBe("combobox");
    expect(screen.queryByRole("radiogroup", { name: /scope/i })).toBeNull();
  });

  it("19.35 results replace the page list while the open page stays open", async () => {
    await openAt("/settings/chat");
    fireEvent.change(searchBox(), { target: { value: "heap" } });
    expect(screen.queryByTestId("settings-nav-group-models")).toBeNull();
    expect(screen.getByTestId("settings-search-results")).toBeTruthy();
    expect(window.location.pathname).toBe("/settings/chat");
    expect(await screen.findByTestId("editor-large-file-limit-input")).toBeTruthy();
  });

  const dirtyChatThenPickHeap = async () => {
    await openAt("/settings/chat");
    fireEvent.change(await screen.findByTestId("editor-large-file-limit-input"), { target: { value: "11" } });
    await screen.findByTestId("nav-dirty-chat");
    fireEvent.change(searchBox(), { target: { value: "heap" } });
    fireEvent.click(screen.getByTestId("search-hit-server-heap-max-old-space"));
    await screen.findByTestId("search-guard");
  };

  it("19.44 AE44: picking a result while Chat has unsaved changes asks 'Save your changes on Chat first?'; Stay keeps Chat dirty", async () => {
    await dirtyChatThenPickHeap();
    const g = screen.getByTestId("search-guard");
    expect(g.textContent).toContain("Save your changes on Chat first?");
    expect(g.textContent).toContain("1 change on Chat is not saved yet.");
    for (const name of ["Stay", "Discard", "Save and go"]) expect(within(g).getByRole("button", { name })).toBeTruthy();
    fireEvent.click(within(g).getByRole("button", { name: "Stay" }));
    expect(screen.queryByTestId("search-guard")).toBeNull();
    expect(window.location.pathname).toBe("/settings/chat");
    expect(screen.getByTestId("settings-save-bar").textContent).toMatch(/1 unsaved change/);
  });

  it("19.44 AE44: Discard drops Chat's draft and opens Server with nothing dirty", async () => {
    await dirtyChatThenPickHeap();
    fireEvent.click(screen.getByTestId("search-guard-discard"));
    await waitFor(() => expect(window.location.pathname).toBe("/settings/server"));
    expect(screen.queryByTestId("nav-dirty-chat")).toBeNull();
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    expect(puts()).toHaveLength(0);
  });

  it("19.44 AE44: Save and go saves, then opens Server", async () => {
    await dirtyChatThenPickHeap();
    fireEvent.click(screen.getByTestId("search-guard-save"));
    await waitFor(() => expect(window.location.pathname).toBe("/settings/server"));
    expect(puts()).toHaveLength(1);
  });

  it("19.44 AE44: a result on the open page needs no guard", async () => {
    await openAt("/settings/chat");
    fireEvent.change(await screen.findByTestId("editor-large-file-limit-input"), { target: { value: "11" } });
    await screen.findByTestId("nav-dirty-chat");
    fireEvent.change(searchBox(), { target: { value: "large-file" } });
    fireEvent.click(screen.getByTestId("search-hit-chat-large-file"));
    expect(screen.queryByTestId("search-guard")).toBeNull();
  });

  it("19.44 AE44: a dirty add-on page asks the same question and Discard opens Server", async () => {
    plugins = [pluginRow("flows", "Flows")];
    await openAt("/settings/plugins/flows");
    fireEvent.click(await screen.findByTestId("stub-edit-flows"));
    await screen.findByTestId("nav-dirty-plugins/flows");
    fireEvent.change(searchBox(), { target: { value: "heap" } });
    fireEvent.click(screen.getByTestId("search-hit-server-heap-max-old-space"));
    const g = await screen.findByTestId("search-guard");
    expect(g.textContent).toContain("Save your changes on Flows first?");
    expect(window.location.pathname).toBe("/settings/plugins/flows");
    fireEvent.click(screen.getByTestId("search-guard-discard"));
    await waitFor(() => expect(window.location.pathname).toBe("/settings/server"));
  });

  // See change: settings-search-coverage (test-plan #F1, #F2).
  it("F1 an option-label hit opens Server, expands Session memory limits and pulses the replay row", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    await openAt("/settings/appearance");
    fireEvent.change(searchBox(), { target: { value: "recent only" } });
    expect(within(screen.getByTestId("search-hit-server-replay-mode")).getByText(/matches “Recent only”/)).toBeTruthy();
    fireEvent.keyDown(searchBox(), { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("server-replay-mode").getAttribute("data-flash")).toBe("true"));
    expect(window.location.pathname).toBe("/settings/server");
    expect(screen.getByRole("button", { name: /Session memory limits/ }).getAttribute("aria-expanded")).toBe("true");
    expect(searchBox().value).toBe("");
  });

  it("F2 a typo hit opens Server and pulses Sessions kept in memory", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    await openAt("/settings/appearance");
    fireEvent.change(searchBox(), { target: { value: "sesison memory" } });
    fireEvent.click(screen.getByTestId("search-hit-server-max-cached"));
    await waitFor(() => expect(screen.getByTestId("server-max-cached").getAttribute("data-flash")).toBe("true"));
    expect(window.location.pathname).toBe("/settings/server");
  });

  it("19.37 a newly loaded add-on page is searchable without rebuilding the built-in index", async () => {
    await openAt("/settings/chat");
    fireEvent.change(searchBox(), { target: { value: "flows" } });
    // "Workflows" (Folder access) holds "flows": only the add-on PAGE hit is absent before the add-on loads.
    expect(screen.queryByTestId("search-hit-page-plugins-flows")).toBeNull();
    cleanup();
    plugins = [pluginRow("flows", "Flows")];
    await openAt("/settings/chat");
    fireEvent.change(searchBox(), { target: { value: "flows" } });
    await waitFor(() => expect(screen.getByTestId("search-hit-page-plugins-flows")).toBeTruthy());
    expect(within(screen.getByRole("listbox")).getByRole("group", { name: "Add-on settings › Flows" })).toBeTruthy();
  });

  it("19.45 AE45: picking 'Pair your phone' leaves Settings for the start page's phone step", async () => {
    await openAt("/settings/chat");
    fireEvent.change(searchBox(), { target: { value: "phone" } });
    const push = vi.spyOn(window.history, "pushState");
    fireEvent.click(screen.getByTestId("search-hit-setup-phone"));
    // Settings is mounted standalone here, so it re-routes itself; the app unmounts it on `/`.
    await waitFor(() => expect(push.mock.calls.some((c) => c[2] === "/?setup=phone")).toBe(true));
  });
});

// See change: settings-hotfix (test-plan #S5): plugin entry text is untrusted and renders as text only.
describe("plugin search entry text is plain text (S5)", () => {
  it("shows a hostile label and keyword literally; no img or b element appears", () => {
    const rows = [
      {
        id: "evil",
        displayName: "Evil",
        status: { enabled: true, loaded: true },
        searchEntries: [{ label: "<img src=x onerror=alert(1)>", configKey: "k", keywords: ["<b>x</b>"] }],
      },
    ];
    const pages = settingsSearchPages({ ...railModel(), addons: { label: "Add-on settings", items: [{ key: "plugins/evil", path: "/settings/plugins/evil", label: "Evil", icon: "", pluginId: "evil" }] } });
    const entries = [...SEARCH_ENTRIES, ...pluginSearchEntries(rows)];
    function Box() {
      const [q, setQ] = useState("");
      return <RailSearch query={q} onQueryChange={setQ} hits={q ? searchSettings(q, pages, {}, entries) : []} onPick={() => {}} />;
    }
    const { container } = render(<Box />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "img" } });
    const list = screen.getByRole("listbox");
    expect(list.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(list.querySelector("img, b")).toBeNull();
    expect(container.querySelector("img[src='x']")).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "<b>x</b>" } });
    expect(container.querySelector("b")).toBeNull();
  });
});

// ── Built-in entries for Remote access (settings-hotfix 9.7, test-plan #S7) ─────────────────────
vi.mock("../../Gateway/GatewayPairQR.js", () => ({ GatewayPairQR: () => createElement("div", { "data-testid": "pair-qr-stub" }) }));
vi.mock("../../connectivity/UsersSection.js", () => ({ UsersSection: () => createElement("div", { "data-testid": "users-stub" }) }));

describe("Remote access search entries", () => {
  const headings = (q: string) => searchSettings(q, settingsSearchPages(railModel()), {}, SEARCH_ENTRIES).map((h) => `${h.heading} / ${h.section} / ${h.label}`);
  it("'qr code', 'bypassHosts' and 'trust whole networks' land on Remote access sections; nothing points at Devices or Overview › Advanced", () => {
    expect(headings("qr code")).toContain("Security & access › Remote access / Devices / Pair a device");
    expect(headings("bypassHosts")).toEqual(["Security & access › Remote access / On my Wi-Fi / Hosts that skip sign-in"]);
    expect(headings("trust whole networks")).toContain("Security & access › Remote access / On my Wi-Fi / Trust whole networks");
    for (const q of ["qr code", "bypassHosts", "trust whole networks", "pair", "hosts", "addresses"]) {
      // Overview › Advanced holds real host rows now; only its link-only "Trust whole networks" row must never be a result.
      expect(headings(q).filter((h) => /› Devices|Overview \/ Advanced \/ Trust whole networks/.test(h))).toEqual([]);
    }
  });
  it("picking 'Pair a device' opens /settings/remote-access (no hash) and pulses the Devices target; picking 'Hosts that skip sign-in' expands On my Wi-Fi and pulses the field", async () => {
    mockApi({ config: raBaseConfig() });
    window.history.replaceState({}, "", "/settings/providers");
    Element.prototype.scrollIntoView = vi.fn();
    render(<SettingsPanel />);
    await screen.findByTestId("settings-nav-rail");
    type("qr code");
    fireEvent.click(await screen.findByTestId("search-hit-pair-a-device"));
    await waitFor(() => expect(screen.getByTestId("pair-a-device").getAttribute("data-flash")).toBe("true"));
    expect(window.location.pathname).toBe("/settings/remote-access");
    expect(window.location.hash).toBe("");
    type("bypassHosts");
    fireEvent.click(await screen.findByTestId("search-hit-trusted-networks"));
    await waitFor(() => expect(screen.getByTestId("trusted-networks").getAttribute("data-flash")).toBe("true"));
    expect(screen.getByTestId("remote-access-card-wifi-toggle").getAttribute("aria-expanded")).toBe("true");
  });
});
