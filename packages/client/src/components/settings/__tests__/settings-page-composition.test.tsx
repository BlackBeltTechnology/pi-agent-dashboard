import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { CardSectionsProvider } from "../../../lib/state/CardSectionsContext.js";
import { SettingsPanel } from "../SettingsPanel.js";

// Page -> section -> field composition after the settings reorganisation.
// Harness glue copied from ../../__tests__/SettingsPanel.test.tsx.
// See change: reorganize-settings-pages-and-descriptions.

const { fetchAutoInitWorktreePref, setAutoInitWorktreePref } = vi.hoisted(() => ({
  fetchAutoInitWorktreePref: vi.fn(),
  setAutoInitWorktreePref: vi.fn(),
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

// Plugin-page seam for the dirty-plugin-page rail gate (#E8a/#E9): a real
// plugin body needs the plugin runtime's slot machinery, but the gate only
// needs a registered DIRTY draft source filed under the plugin's page plus a
// caller that drives `requestRailNavigate` WITH a scroll target. The stub
// registers exactly that and exposes the trigger button.
vi.mock("../PluginSettingsPage.js", async () => {
  const { createElement } = await import("react");
  const { useSettingsDraftSource } = await import("@blackbelt-technology/dashboard-plugin-runtime");
  return {
    PluginNotFoundNotice: ({ pluginId }: { pluginId: string }) =>
      createElement("div", { "data-testid": "plugin-not-found-notice" }, pluginId),
    PluginSettingsPage: ({ onNavigate }: { onNavigate: (to: string, scrollTarget?: string) => void }) => {
      useSettingsDraftSource({
        id: "test-plugin-draft",
        page: "plugins/test-plugin",
        isDirty: true,
        commit: async () => {},
        reset: () => {},
      });
      return createElement(
        "button",
        {
          "data-testid": "plugin-nav-with-target",
          onClick: () => onNavigate("/settings/developer", "dev-build"),
        },
        "navigate with target",
      );
    },
  };
});

const mockConfig = {
  port: 8000,
  piPort: 9999,
  autoStart: true,
  autoShutdown: true,
  shutdownIdleSeconds: 300,
  spawnStrategy: "headless",
  tunnel: { enabled: true, watchdog: { enabled: true, intervalMs: 30000, failureThreshold: 3, probeTimeoutMs: 5000 } },
  devBuildOnReload: false,
  dashboardName: "",
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};

function mockFetchConfig() {
  return vi.fn().mockImplementation((url: string, options?: any) => {
    // Fixtures for the pi runtime row tests — unset keeps the legacy
    // everything-else-404 behaviour so pre-existing cases are untouched.
    if (healthFixture && url === "/api/health") {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(healthFixture) });
    }
    if (pluginsFixture && url === "/api/plugins") {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, plugins: pluginsFixture }) });
    }
    if (piSettingsFixture && url === "/api/pi-settings") {
      return Promise.resolve({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: () => Promise.resolve(piSettingsFixture) });
    }
    if (url === "/api/config" && !options?.method) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
    }
    if (url === "/api/config" && options?.method === "PUT") {
      return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  });
}

// Mutable per-test fixtures. `healthFixture` null = /api/health falls through
// to the 404 branch (compatibility + piRuntime both null → advisory hidden,
// row hidden — the pre-change rendering).
let healthFixture: Record<string, unknown> | null = null;
let pluginsFixture: Array<Record<string, unknown>> | null = null;
let piSettingsFixture: Record<string, unknown> | null = null;

const HEALTHY_COMPATIBILITY = {
  minimum: "0.78.0",
  recommended: "0.80.0",
  maximum: null,
  current: "0.80.0",
};

function healthPayload(piRuntime: Record<string, unknown> | null) {
  return { compatibility: HEALTHY_COMPATIBILITY, piRuntime };
}

function piRuntimeFixture(over: Record<string, unknown> = {}) {
  return { spawnVersion: "0.84.1", moduleVersion: "0.84.1", consumerDiverged: false, consumerMessage: null, ...over };
}

const TEST_PLUGIN_ROW = {
  id: "test-plugin",
  displayName: "Test Plugin",
  priority: 0,
  hasServer: false,
  hasBridge: false,
  hasClient: true,
  claims: [{ slot: "settings-section" }],
  status: { id: "test-plugin", displayName: "Test Plugin", enabled: true, loaded: true, claims: 1 },
};

/** Record every fetch URL so the single-poller assertion can count exactly. */
function spyOnFetchCalls(): Array<{ url: string; method?: string }> {
  const inner = global.fetch as unknown as (url: string, options?: any) => Promise<unknown>;
  const calls: Array<{ url: string; method?: string }> = [];
  (global as { fetch: unknown }).fetch = vi.fn().mockImplementation((url: string, options?: any) => {
    calls.push({ url, method: options?.method });
    return inner(url, options);
  });
  (global as { __fetchCalls?: Array<{ url: string; method?: string }> }).__fetchCalls = calls;
  return calls;
}

const healthCalls = (calls: Array<{ url: string }>) => calls.filter((c) => c.url === "/api/health");

/** jsdom has no real layout: stub scrollIntoView, restore after the test. */
function stubScrollIntoView() {
  const fn = vi.fn();
  const proto = Element.prototype as unknown as Record<string, unknown>;
  const prev = proto.scrollIntoView;
  proto.scrollIntoView = fn;
  return {
    fn,
    restore: () => {
      if (prev === undefined) delete proto.scrollIntoView;
      else proto.scrollIntoView = prev;
    },
  };
}

function setPath(path: string) {
  window.history.replaceState({}, "", path);
}

function gotoPage(name: string) {
  const rail = screen.getByTestId("settings-nav-rail");
  fireEvent.click(within(rail).getByRole("button", { name }));
}

describe("settings page composition", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    setPath("/settings/general");
    global.fetch = mockFetchConfig();
  });

  afterEach(() => {
    cleanup();
    piSettingsFixture = null;
  });

  // test-plan #F5
  it("renders the App name on Appearance and not on Sessions", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    expect(screen.getByTestId("appearance-app-name")).toBeTruthy();

    // Wait on a control unique to the Sessions page — "Sessions" itself matches
    // both the nav-rail button and the section heading.
    gotoPage("Sessions");
    await waitFor(() => screen.getByText("Name new sessions for me"));
    expect(screen.queryByTestId("appearance-app-name")).toBeNull();
  });

  // test-plan #F17
  it("editing the App name marks Appearance dirty, not Sessions", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    const input = screen.getByRole("textbox", { name: "App name" });
    fireEvent.change(input, { target: { value: "laptop" } });

    const saveBar = await waitFor(() => screen.getByTestId("settings-save-bar"));
    expect(within(saveBar).getByRole("button", { name: "Appearance" })).toBeTruthy();
    expect(within(saveBar).queryByRole("button", { name: "Sessions" })).toBeNull();
  });

  // test-plan #F14 — the duplicate instant-apply toggle is gone (D7).
  it("has exactly one debug-events control across the whole panel", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    const pages = ["Chat", "Server", "Sessions", "OpenSpec", "Developer"];
    let total = 0;
    for (const page of pages) {
      gotoPage(page);
      await waitFor(() => screen.getByTestId("settings-nav-rail"));
      // The Chat page keeps it under its collapsed Advanced disclosure.
      if (page === "Chat") fireEvent.click(await screen.findByRole("button", { name: /^Advanced/ }));
      total += screen.queryAllByTestId("chat-debug").length;
      // the old Developer control's label must be gone entirely
      expect(screen.queryByText(/Show debug events/)).toBeNull();
    }
    expect(total).toBe(1);
  });

  // test-plan #F12
  it("keeps chat-display on Chat only, with no Developer chat-display section", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    expect(screen.queryByTestId("chat-tokens")).toBeNull();
    gotoPage("Chat");
    await waitFor(() => screen.getByTestId("chat-tokens"));

    gotoPage("Developer");
    await waitFor(() => screen.getByText("Rebuild when pi reloads"));
    expect(screen.queryByTestId("chat-tokens")).toBeNull();
  });

  // test-plan #F1 — the Default model moved off Sessions (the spec retires "first control on Sessions").
  it("renders the default-model control first on Default model & roles, and not on Sessions", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Default model & roles");
    await waitFor(() => screen.getByTestId("default-model"));

    const content = screen.getByTestId("settings-content");
    const controls = content.querySelectorAll("input, select, button");
    expect(controls.length).toBeGreaterThan(1);
    // The very first control on the page must live inside the Default model card.
    expect(screen.getByTestId("default-model-card").contains(controls[0])).toBe(true);

    gotoPage("Sessions");
    await waitFor(() => screen.getByText("Name new sessions for me"));
    expect(Array.from(screen.getByTestId("settings-content").querySelectorAll("label")).some((l) => l.textContent === "Default model")).toBe(false);
  });

  /**
   * The naming model is the `naming` ROLE, so it is configured in the Roles
   * panel — one source of truth, no second preference. Without a pointer the
   * operator has no way to discover that from the toggle, and an unassigned
   * `naming` reads as "auto-naming is broken" rather than "@fast is used".
   * See change: fix-auto-naming-reasoning-model (test-plan #F5).
   */
  it("F5: the auto-name toggle points at the @naming role and its @fast fallback", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Sessions");
    await waitFor(() => screen.getByText("Name new sessions for me"));

    fireEvent.click(within(screen.getByTestId("sessions-auto-name")).getByRole("button", { name: /Name new sessions for me/ }));
    const pointer = screen.getByTestId("auto-name-model-pointer");
    // The pointer sits in the row's `?` help (style lock S1); the role names read "Naming" / "Fast".
    expect(pointer.textContent).toMatch(/Naming role/);
    expect(pointer.textContent).toMatch(/Default model & roles/);
    expect(pointer.textContent).toMatch(/Fast role/);
  });

  // test-plan #F2
  it("states the brand-new-only caveat on the default-model callout", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Default model & roles");
    await waitFor(() => screen.getByTestId("default-model"));

    // The caveat sits in the row's `?` help, not in the row (style lock S1).
    fireEvent.click(within(screen.getByTestId("default-model")).getByRole("button", { name: "About Default model" }));
    expect(await screen.findByText(/brand-new sessions/i)).toBeTruthy();
    expect(screen.getByText(/resumed session keeps the model/i)).toBeTruthy();
  });

  // test-plan #F3
  it("renders the default-model row inside a kit card, with no severity-info callout (AE27)", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Default model & roles");
    await waitFor(() => screen.getByTestId("default-model"));

    const card = screen.getByTestId("default-model-card");
    expect(card.contains(screen.getByTestId("default-model"))).toBe(true);
    expect(card.innerHTML).not.toMatch(/--severity-info-/);
  });

  // See change: settings-hotfix (test-plan #I2): no info-tone notices inside Settings.
  it("I2: Sessions › Retry has no info notice; its HelpTip holds the explanation", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Sessions");
    await screen.findByTestId("retry-enabled-toggle");
    const retry = screen.getByTestId("retry-settings-section");
    const content = screen.getByTestId("settings-content");
    expect(content.innerHTML).not.toMatch(/--severity-info-/);
    fireEvent.click(retry.querySelector("[data-testid=settings-help]") as HTMLElement);
    expect(screen.getByTestId("settings-help-tip").textContent).toMatch(/pi tries again after short-lived provider errors/);
  });

  it("I2: pi › Updates and privacy has no info notice, no empty row and no doubled divider", async () => {
    piSettingsFixture = {
      success: true,
      settings: { collapseChangelog: true },
      raw: '{"collapseChangelog":true}',
      etag: "etag-1",
      themes: ["dark", "light", "system"],
      legacyCredentials: [],
    };
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("pi");
    const card = await screen.findByTestId("pi-settings-category-updates");
    const content = screen.getByTestId("settings-content");
    expect(content.innerHTML).not.toMatch(/--severity-info-/);
    expect(screen.queryByTestId("pi-settings-attribution-note")).toBeNull();
    const changelog = within(card).getByTestId("pi-settings-row-collapseChangelog");
    const rows = Array.from(changelog.parentElement?.children ?? []);
    for (const r of rows) expect((r.textContent ?? "").trim(), "empty row").not.toBe("");
    const idx = rows.indexOf(changelog);
    if (idx > 0) expect((rows[idx - 1].textContent ?? "").trim().length).toBeGreaterThan(0);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].tagName === "HR" && rows[i - 1].tagName === "HR", "adjacent dividers").toBe(false);
    }
  });

  // test-plan #F4
  it("groups the Sessions page into the five visible sections plus Advanced, in order", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Sessions");
    await waitFor(() => screen.getByText("Name new sessions for me"));

    const content = screen.getByTestId("settings-content");
    const text = content.textContent ?? "";
    const order = ["New sessions", "Session list", "Worktrees", "Reliability", "Notifications", "Advanced"];
    const positions = order.map((title) => text.indexOf(title));

    positions.forEach((pos, i) => expect(pos, `"${order[i]}" section missing`).toBeGreaterThan(-1));
    for (let i = 1; i < positions.length; i++) {
      expect(positions[i], `${order[i]} must follow ${order[i - 1]}`).toBeGreaterThan(positions[i - 1]);
    }
  });

  // See change: pi-settings-full-coverage (test-plan #F1): pi's settings editor moved to its own page.
  it("keeps pi's global settings editor off Sessions", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Sessions");
    await waitFor(() => screen.getByText("Name new sessions for me"));
    const content = screen.getByTestId("settings-content");
    expect(content.textContent).not.toContain("pi settings (global)");
    expect(screen.queryByTestId("pi-settings-section")).toBeNull();
    expect(screen.queryByTestId("pi-settings-page")).toBeNull();
  });

  // test-plan #F7
  it("nests the idle-shutdown delay beneath the toggle that gates it", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Server");
    await waitFor(() => screen.getByText("Stop the server when idle", { selector: "span" }));

    const gate = screen.getByTestId("server-auto-shutdown");
    const dependent = screen.getByTestId("server-idle-seconds");

    // the dependent row is indented beneath its gate (the kit Row `indent` rail), the gate itself is not
    expect(dependent.className, "dependent is not indented").toContain("border-l-2");
    expect(gate.className).not.toContain("border-l-2");
  });

  // test-plan #F8
  it("nests the reasoning dependents beneath the reasoning toggle", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Chat");
    await waitFor(() => screen.getByTestId("chat-reasoning"));

    const gate = screen.getByTestId("chat-reasoning");
    const group = screen.getByRole("group", { name: "Reasoning options" });
    expect(group.contains(screen.getByTestId("chat-fold"))).toBe(true);
    expect(group.contains(screen.getByTestId("chat-keep-open"))).toBe(true);
    expect(group.contains(screen.getByTestId("chat-inline"))).toBe(true);
    expect(group.contains(gate)).toBe(false);
  });

  // test-plan #F9
  it("collapses the OpenSpec polling knobs under Advanced, behind the enable switch (AE128)", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("OpenSpec");
    await waitFor(() => screen.getByRole("switch", { name: "Watch OpenSpec changes" }));

    // Closed by default: no knob is rendered until Advanced is opened.
    expect(screen.queryByRole("spinbutton", { name: "Check every" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));
    const advanced = screen.getByTestId("settings-advanced");
    for (const knob of ["Check every", "Spread checks out", "Checks at the same time", "Skip unchanged changes"]) {
      expect(within(advanced).getByRole(knob === "Skip unchanged changes" ? "combobox" : "spinbutton", { name: knob }), `${knob} not under Advanced`).toBeTruthy();
    }
    expect(advanced.contains(screen.getByRole("switch", { name: "Watch OpenSpec changes" }))).toBe(false);
  });

  // test-plan #F13 — D8: three visual sub-sections, one draft source.
  it("shows a single Chat chip however many chat-display sub-sections are edited", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    gotoPage("Chat");
    await waitFor(() => screen.getByRole("switch", { name: "Token and cost line" }));

    // one control from each of the three sub-sections
    for (const label of ["Token and cost line", "Show the model's reasoning", "Show what a tool returned"]) {
      // Address the switch by its accessible name rather than walking up to the
      // nearest <div> and taking that subtree's first <button>: the old
      // selector silently clicks a neighbouring control whenever the field
      // markup regroups, and a click on the wrong control still "succeeds".
      const toggle = screen.getByRole("switch", { name: label });
      const before = toggle.getAttribute("aria-checked");
      fireEvent.click(toggle);
      // Pin the click itself. Without this the two failure modes -- the click
      // never landed, vs. it landed but the dirty state never reached the save
      // bar -- are indistinguishable, and both surface as the same misleading
      // "unable to find settings-save-bar".
      expect(toggle.getAttribute("aria-checked"), `${label} did not flip`).not.toBe(before);
      const saveBar = await waitFor(() => screen.getByTestId("settings-save-bar"));
      expect(within(saveBar).getAllByRole("button", { name: "Chat" })).toHaveLength(1);
    }
  });

  // test-plan #F6 — the tunnel watchdog fields live on Remote access ("Keep the link alive"); Server has none.
  it("keeps the tunnel watchdog fields on Remote access, not Server", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    gotoPage("Remote access");
    // Folded under Advanced (mock 2026-12-01-settings-remote-access): "Keep the link alive" + its three numbers.
    fireEvent.click(await screen.findByRole("button", { name: /^Advanced/ }));
    await waitFor(() => screen.getAllByText(/Keep the link alive/i));
    expect(screen.getByText("Check every")).toBeTruthy();

    // F6 has two halves: present on Remote access AND absent from Server.
    gotoPage("Server");
    await waitFor(() => screen.getByText("Session memory limits"));
    expect(screen.queryByText(/Keep the link alive/i)).toBeNull();
    expect(screen.queryByText("Check every")).toBeNull();
    expect(screen.queryByText(/Reconnect after/i)).toBeNull();
  });

  // Regression: the chat-display draft used to be re-seeded from the baseline
  // on the section's MOUNT pass, so a toggle flipped between the commit that
  // painted it and the passive-effect flush was silently reverted (the dirty
  // flag is written during render, so the effect still read "clean"). Under
  // load this surfaced as a flaky "Token stats bar did not flip" in CI, and
  // for a real user as a fast first click on Settings doing nothing.
  //
  // The interleaving is pinned by clicking from a MutationObserver callback --
  // the same microtask checkpoint `waitFor` wakes on -- which runs right after
  // the commit that paints the toggle and before the scheduler's macrotask that
  // flushes the new passive effects.
  it("keeps a toggle flipped before the mount effects flush", async () => {
    let releaseConfig: () => void = () => {};
    const gate = new Promise<void>((resolve) => { releaseConfig = resolve; });
    const inner = mockFetchConfig();
    global.fetch = vi.fn().mockImplementation(async (url: string, options?: any) => {
      if (url === "/api/config" && !options?.method) await gate;
      return inner(url, options);
    });

    setPath("/settings/chat");
    render(<SettingsPanel />);
    expect(screen.queryByTestId("appearance-theme-section")).toBeNull();

    const clickedOnPaint = new Promise<{ before: string | null; after: string | null }>((resolve) => {
      const observer = new MutationObserver(() => {
        const toggle = screen.queryByRole("switch", { name: "Token and cost line" });
        if (!toggle) return;
        observer.disconnect();
        const before = toggle.getAttribute("aria-checked");
        fireEvent.click(toggle);
        resolve({ before, after: toggle.getAttribute("aria-checked") });
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });

    releaseConfig();
    const { before, after } = await clickedOnPaint;

    expect(before).toBe("true");
    expect(after, "click did not flip the toggle").toBe("false");
    // Survives the passive-effect flush that `fireEvent`'s act() ran on exit.
    expect(screen.getByRole("switch", { name: "Token and cost line" }).getAttribute("aria-checked")).toBe("false");
    expect(await waitFor(() => screen.getByTestId("settings-save-bar"))).toBeTruthy();
  });

  // ── pi runtime status row — surface-pi-runtime-on-general ────────────────

  // #E1 — the row is permanent: healthy fixture (advisory's visibility
  // condition false) still renders it, with both consumers + shared version.
  it("renders the runtime row on pi although the advisory renders nothing (#E1)", async () => {
    healthFixture = healthPayload(piRuntimeFixture());
    setPath("/settings/pi");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("pi-runtime-card"));

    // The Pi runtime card names the version the sessions run (the lane split lives in the picker).
    const row = screen.getByTestId("pi-runtime-card");
    await waitFor(() => expect(within(row).getByText("pi 0.84.1")).toBeTruthy());
    // The healthy fixture keeps the advisory hidden — the row is NOT gated on
    // the advisory's visibility condition.
    expect(screen.queryByText(/installed;/)).toBeNull();
  });

  // #E6 — state convergence: ONE polling instance feeds both surfaces. The
  // panel tree also mounts pre-existing ONE-SHOT /api/health readers
  // (staleness banner, plugin-enabled-set, launch-source), so the mount count
  // is ≥1 — what pins the single-poller invariant is the DELTA: exactly +1
  // across the 90s window (one 60s tick of the panel-owned poller). A second
  // live poller — e.g. a row-mounted hook — would make the delta ≥2. The row
  // issuing zero fetches is asserted directly in its own suite (#E5).
  it("has exactly one health poller: +1 fetch across 90s (#E6)", async () => {
    healthFixture = healthPayload(piRuntimeFixture());
    pluginsFixture = null;
    setPath("/settings/pi");
    vi.useFakeTimers();
    try {
      const calls = spyOnFetchCalls();
      render(<SettingsPanel />);
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(screen.getByTestId("pi-runtime-card")).toBeTruthy();
      const atMount = healthCalls(calls).length;
      expect(atMount).toBeGreaterThanOrEqual(1);

      await act(async () => { await vi.advanceTimersByTimeAsync(90_000); });
      expect(healthCalls(calls).length).toBe(atMount + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  // #E12 — the row is a status surface, not a field: no CONFIG_FIELD_PAGE
  // entry, no Save Bar contribution. Clean panel + row → no Save Bar at all.
  it("the row contributes no dirty state — no Save Bar on a clean panel (#E12)", async () => {
    healthFixture = healthPayload(piRuntimeFixture());
    pluginsFixture = null;
    setPath("/settings/pi");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("pi-runtime-card"));
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  // #E8(b) — built-in draft dirty on General must NOT block the rail helper:
  // the gate exists for plugin-page edits only. Navigates immediately, no
  // prompt, and the scroll target is consumed after the destination renders.
  it("built-in draft dirty on Appearance: Change… opens the picker in place, no prompt, no navigation (#E8b, AE33)", async () => {
    healthFixture = healthPayload(piRuntimeFixture());
    pluginsFixture = null;
    const scroll = stubScrollIntoView();
    render(<SettingsPanel />);
    try {
      await waitFor(() => screen.getByTestId("appearance-theme-section"));
      // Make the panel dirty through a real General field.
      const input = screen.getByRole("textbox", { name: "App name" });
      fireEvent.change(input, { target: { value: "laptop" } });
      await waitFor(() => screen.getByTestId("settings-save-bar"));

      gotoPage("pi");
      fireEvent.click(await waitFor(() => screen.getByTestId("pi-runtime-status-change")));

      expect(screen.queryByTestId("unsaved-changes-dialog")).toBeNull();
      expect(window.location.pathname).toBe("/settings/pi");
      await waitFor(() => screen.getByTestId("pi-runtime-section"));
    } finally {
      scroll.restore();
    }
  });

  // #E8(a) + #E9 — from a DIRTY PLUGIN page the same request takes the same
  // confirmation round trip the Save Bar chips take, and the scroll target
  // survives the deferral: consumed when the confirmed navigation renders the
  // destination. No new or strengthened gate.
  it("dirty plugin page + scroll target: confirm round trip, target survives deferral (#E8a/#E9)", async () => {
    healthFixture = healthPayload(piRuntimeFixture());
    pluginsFixture = [TEST_PLUGIN_ROW];
    setPath("/settings/plugins/test-plugin");
    const scroll = stubScrollIntoView();
    render(<SettingsPanel />);
    try {
      const trigger = await waitFor(() => screen.getByTestId("plugin-nav-with-target"));
      // The stub's dirty draft source must be registered before the click —
      // the Save Bar appearing proves the registry knows about it.
      await waitFor(() => screen.getByTestId("settings-save-bar"));

      fireEvent.click(trigger);
      // (a) same gate as the chips: the confirmation round trip, not a
      // silent navigate, and not a scroll either.
      await waitFor(() => screen.getByTestId("unsaved-changes-dialog"));
      expect(scroll.fn).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId("unsaved-discard"));
      // (e9) deferred navigation completes AND consumes the pending
      // scroll-target ref — the section scrolls in after the destination
      // renders; the route stays plain /settings/<page>.
      await waitFor(() => expect(screen.queryByTestId("unsaved-changes-dialog")).toBeNull());
      expect(window.location.pathname).toBe("/settings/developer");
      expect(window.location.search).toBe("");
      await waitFor(() => expect(scroll.fn).toHaveBeenCalled());
    } finally {
      scroll.restore();
      pluginsFixture = null;
    }
  });

  // ── External one-shot `?scroll=<testid>` (card-sections-global-pointer, D4) ──

  /** `/api/config` GET held until `resolve()` (or `reject()`). */
  function deferConfig() {
    let resolve!: () => void;
    let reject!: () => void;
    const gate = new Promise<void>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    const inner = mockFetchConfig();
    global.fetch = vi.fn().mockImplementation((url: string, options?: any) =>
      url === "/api/config" && !options?.method ? gate.then(() => inner(url, options)) : inner(url, options),
    );
    return { resolve: () => act(async () => resolve()), reject: () => act(async () => reject()) };
  }

  const replaced = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => c[2]);
  const selectorFor = (v: string) => `[data-testid="${v}"]`;

  // AE54 (19.54): the old Session card sections link lands on Session cards.
  it("AE54: /settings/general?scroll=card-sections-settings lands on Session cards", async () => {
    setPath("/settings/general?scroll=card-sections-settings");
    const scroll = stubScrollIntoView();
    try {
      render(<SettingsPanel />);
      await waitFor(() => expect(window.location.pathname).toBe("/settings/session-cards"));
      await waitFor(() => screen.getByTestId("cards-page"));
    } finally {
      scroll.restore();
    }
  });

  it("scrolls the ?scroll= target once after config loads, then replaces the param away (#E6)", async () => {
    const cfg = deferConfig();
    setPath("/settings/session-cards?scroll=card-sections-settings");
    const scroll = stubScrollIntoView();
    const replace = vi.spyOn(window.history, "replaceState");
    try {
      render(<SettingsPanel />);
      await act(async () => {});
      expect(scroll.fn).not.toHaveBeenCalled();
      expect(replaced(replace)).not.toContain("/settings/session-cards");
      await cfg.resolve();
      await waitFor(() => expect(scroll.fn).toHaveBeenCalledTimes(1));
      const target = scroll.fn.mock.contexts[0] as Element;
      expect(target.getAttribute("data-testid")).toBe("card-sections-settings");
      await waitFor(() => expect(replaced(replace)).toContain("/settings/session-cards"));
      expect(window.location.pathname).toBe("/settings/session-cards");
      expect(window.location.search).toBe("");
      expect(scroll.fn).toHaveBeenCalledTimes(1);
    } finally {
      scroll.restore();
    }
  });

  it("unknown ?scroll= target: no scroll, param still removed (#E7)", async () => {
    setPath("/settings/appearance?scroll=does-not-exist");
    const scroll = stubScrollIntoView();
    try {
      render(<SettingsPanel />);
      await waitFor(() => screen.getByTestId("appearance-theme-section"));
      await waitFor(() => expect(window.location.search).toBe(""));
      expect(window.location.pathname).toBe("/settings/appearance");
      expect(scroll.fn).not.toHaveBeenCalled();
    } finally {
      scroll.restore();
    }
  });

  it("hostile ?scroll= values never reach querySelector and never throw (#E8)", async () => {
    const rejected = ['"]', 'a"],body[x="', "a".repeat(65), "a b"];
    const accepted = ["dep-chip-blockedBy", "a".repeat(64)];
    for (const v of [...rejected, ...accepted]) {
      cleanup();
      vi.restoreAllMocks();
      global.fetch = mockFetchConfig();
      setPath(`/settings/appearance?scroll=${encodeURIComponent(v)}`);
      const qs = vi.spyOn(document, "querySelector");
      render(<SettingsPanel />);
      await waitFor(() => screen.getByTestId("appearance-theme-section"));
      await waitFor(() => expect(window.location.search).toBe(""));
      const selectors = qs.mock.calls.map((c) => c[0]);
      if (rejected.includes(v)) expect(selectors).not.toContain(selectorFor(v));
      else expect(selectors).toContain(selectorFor(v));
    }
  });

  it("no ?scroll=: no scroll, no replace; the internal rail target still scrolls route-free (#E9)", async () => {
    healthFixture = healthPayload(piRuntimeFixture());
    pluginsFixture = null;
    const scroll = stubScrollIntoView();
    setPath("/settings/pi");
    const replace = vi.spyOn(window.history, "replaceState");
    try {
      render(<SettingsPanel />);
      await waitFor(() => screen.getByTestId("pi-runtime-card"));
      await act(async () => {});
      expect(scroll.fn).not.toHaveBeenCalled();
      expect(replaced(replace)).toEqual([]);
      // Change… opens the picker in place (AE33): no navigation, no scroll.
      fireEvent.click(await waitFor(() => screen.getByTestId("pi-runtime-status-change")));
      await waitFor(() => screen.getByTestId("pi-runtime-section"));
      expect(window.location.pathname).toBe("/settings/pi");
      expect(window.location.search).toBe("");
    } finally {
      scroll.restore();
      healthFixture = null;
    }
  });

  it("StrictMode double effects scroll exactly once (#F1)", async () => {
    const cfg = deferConfig();
    setPath("/settings/session-cards?scroll=card-sections-settings");
    const scroll = stubScrollIntoView();
    try {
      render(
        <StrictMode>
          <SettingsPanel />
        </StrictMode>,
      );
      await cfg.resolve();
      await waitFor(() => expect(window.location.search).toBe(""));
      await act(async () => {});
      expect(scroll.fn).toHaveBeenCalledTimes(1);
    } finally {
      scroll.restore();
    }
  });

  it("rejected /api/config: no throw, no scroll, param left in the URL (#X1)", async () => {
    const cfg = deferConfig();
    setPath("/settings/session-cards?scroll=card-sections-settings");
    const scroll = stubScrollIntoView();
    const replace = vi.spyOn(window.history, "replaceState");
    try {
      render(<SettingsPanel />);
      await cfg.reject();
      // Session cards needs no config of its own, so the failed load shows nowhere on it; the
      // rail stays usable and the one-shot param is left untouched (nothing consumed it).
      await act(async () => {});
      expect(scroll.fn).not.toHaveBeenCalled();
      expect(replaced(replace)).not.toContain("/settings/session-cards");
      expect(window.location.search).toBe("?scroll=card-sections-settings");
    } finally {
      scroll.restore();
    }
  });

  it("?scroll= arriving while Settings is already open is consumed (#E12)", async () => {
    const scroll = stubScrollIntoView();
    try {
      render(<SettingsPanel />);
      await waitFor(() => screen.getByTestId("appearance-theme-section"));
      expect(scroll.fn).not.toHaveBeenCalled();
      act(() => window.history.pushState({}, "", "/settings/session-cards?scroll=card-sections-settings"));
      await waitFor(() => expect(scroll.fn).toHaveBeenCalledTimes(1));
      expect((scroll.fn.mock.contexts[0] as Element).getAttribute("data-testid")).toBe("card-sections-settings");
      await waitFor(() => expect(window.location.search).toBe(""));
      expect(window.location.pathname).toBe("/settings/session-cards");
    } finally {
      scroll.restore();
    }
  });

  it("the replace keeps a plugin :sub segment (#E13)", async () => {
    pluginsFixture = null;
    setPath("/settings/plugins/kb?scroll=card-sections-settings");
    const scroll = stubScrollIntoView();
    const replace = vi.spyOn(window.history, "replaceState");
    try {
      render(<SettingsPanel />);
      await waitFor(() => expect(replaced(replace)).toContain("/settings/plugins/kb"));
      expect(window.location.pathname).toBe("/settings/plugins/kb");
      expect(window.location.search).toBe("");
      expect(scroll.fn).not.toHaveBeenCalled();
    } finally {
      scroll.restore();
    }
  });

  it("page resolution ignores ?scroll=; legacy ?tab= upgrade unchanged (#E14)", async () => {
    setPath("/settings/appearance?scroll=x");
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(window.location.pathname).toBe("/settings/appearance");
    cleanup();
    setPath("/settings?tab=security&scroll=x");
    render(<SettingsPanel />);
    await waitFor(() => expect(window.location.pathname).toBe("/settings/security-overview"));
  });

  it("an empty ?scroll= is removed too (CodeRabbit #1201)", async () => {
    setPath("/settings/appearance?scroll=");
    const scroll = stubScrollIntoView();
    try {
      render(<SettingsPanel />);
      await waitFor(() => screen.getByTestId("appearance-theme-section"));
      await waitFor(() => expect(window.location.search).toBe(""));
      expect(window.location.pathname).toBe("/settings/appearance");
      expect(scroll.fn).not.toHaveBeenCalled();
    } finally {
      scroll.restore();
    }
  });

  it("legacy ?tab= + ?scroll= arriving while Settings is open still lands on the legacy page (CodeRabbit #1201)", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    act(() => window.history.pushState({}, "", "/settings?tab=security&scroll=x"));
    await waitFor(() => expect(window.location.pathname).toBe("/settings/security-overview"));
    await act(async () => {});
    expect(window.location.pathname).toBe("/settings/security-overview");
  });
});

// Session cards drafts through the whole panel: Save bar, rail dot, page switches, guards.
// See change: settings-fixes-r2 (groups 3-4).
describe("session cards drafts in the Settings panel", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    global.fetch = mockFetchConfig();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  async function renderCards(initial: CardSectionPrefs, path = "/settings/session-cards") {
    setPath(path);
    const send = vi.fn();
    const tree = (prefs: CardSectionPrefs) => (
      <CardSectionsProvider value={{ prefs, send, connected: true }}>
        <SettingsPanel />
      </CardSectionsProvider>
    );
    const utils = render(tree(initial));
    await waitFor(() => screen.getByTestId("card-sections-settings"));
    return { send, setPrefs: (p: CardSectionPrefs) => utils.rerender(tree(p)) };
  }
  const gitSwitch = () => within(screen.getByTestId("card-row-git")).getByRole("switch");

  // test-plan #F6
  it("F6: a Normal edit shows in the Save bar and marks the rail item", async () => {
    await renderCards({ global: {}, folders: {} });
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    fireEvent.click(gitSwitch());
    expect(within(screen.getByTestId("settings-save-bar")).getByText(/1 unsaved change/)).toBeTruthy();
    expect(screen.getByTestId("nav-dirty-session-cards")).toBeTruthy();
  });

  // test-plan #F7
  it("F7: the edit survives a page switch and back", async () => {
    await renderCards({ global: {}, folders: {} });
    fireEvent.click(gitSwitch());
    gotoPage("Appearance");
    await waitFor(() => screen.getByTestId("appearance-theme-section"));
    expect(screen.getByTestId("nav-dirty-session-cards")).toBeTruthy();
    gotoPage("Session cards");
    await waitFor(() => screen.getByTestId("card-sections-settings"));
    expect(gitSwitch().getAttribute("aria-checked")).toBe("false");
    expect(within(screen.getByTestId("settings-save-bar")).getByText(/1 unsaved change/)).toBeTruthy();
  });

  // test-plan #F8
  it("F8: Save writes each drafted row; the confirming snapshot shows Saved and clears the dot", async () => {
    const { send, setPrefs } = await renderCards({ global: {}, folders: {} });
    fireEvent.click(gitSwitch());
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("switch"));
    fireEvent.click(screen.getByTestId("save-btn"));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send).toHaveBeenCalledWith({ type: "set_card_section_visibility", section: "git", visible: false });
    expect(send).toHaveBeenCalledWith({ type: "set_card_section_visibility", section: "tags", visible: false });
    act(() => setPrefs({ global: { git: false, tags: false }, folders: {} }));
    await waitFor(() => screen.getByTestId("settings-saved"));
    expect(screen.queryByTestId("nav-dirty-session-cards")).toBeNull();
  });

  // test-plan #X1
  it("X1: a write the server never confirms ends in the error state and keeps the edit", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderCards({ global: {}, folders: {} });
    fireEvent.click(gitSwitch());
    fireEvent.click(screen.getByTestId("save-btn"));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await waitFor(() => screen.getByTestId("settings-save-error"));
    expect(gitSwitch().getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("nav-dirty-session-cards")).toBeTruthy();
  });

  // test-plan #X2
  it("X2: Retry after the write landed (snapshot arrived late) sends nothing and shows Saved", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { send, setPrefs } = await renderCards({ global: {}, folders: {} });
    fireEvent.click(gitSwitch());
    fireEvent.click(screen.getByTestId("save-btn"));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await waitFor(() => screen.getByTestId("settings-save-error"));
    expect(send).toHaveBeenCalledTimes(1);
    act(() => setPrefs({ global: { git: false }, folders: {} })); // the missed snapshot, now live
    fireEvent.click(screen.getByTestId("save-retry-btn"));
    await waitFor(() => screen.getByTestId("settings-saved"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  // test-plan #F9
  it("F9: Discard reverts the rows and the preview to the stored values", async () => {
    await renderCards({ global: {}, folders: {} });
    fireEvent.click(gitSwitch());
    expect(screen.getByTestId("pv-folder").querySelector('[data-testid="session-card-git-row"]')).toBeNull();
    fireEvent.click(screen.getByTestId("discard-btn"));
    expect(gitSwitch().getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("pv-folder").querySelector('[data-testid="session-card-git-row"]')).not.toBeNull();
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  // test-plan #E12
  it("E12: the ?scroll= one-shot keeps ?view=focus; the Focus tab is selected", async () => {
    const scroll = stubScrollIntoView();
    try {
      setPath("/settings/session-cards?view=focus&scroll=card-row-git");
      render(
        <CardSectionsProvider value={{ prefs: { global: {}, folders: {} }, send: vi.fn(), connected: true }}>
          <SettingsPanel />
        </CardSectionsProvider>,
      );
      await waitFor(() => expect(window.location.search).toBe("?view=focus"));
      expect(window.location.pathname).toBe("/settings/session-cards");
      expect(screen.getByRole("tab", { name: "Focus mode" }).getAttribute("aria-selected")).toBe("true");
    } finally {
      scroll.restore();
    }
  });

  // test-plan #X3
  it("X3: the 'Differs in N folders' link asks before leaving Settings with unsaved edits", async () => {
    await renderCards({ global: {}, folders: { "/w/a": { git: false } } });
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("switch"));
    fireEvent.click(within(screen.getByTestId("card-row-git")).getByTestId("settings-differs-chip"));
    fireEvent.click(screen.getByRole("button", { name: /Open Folder settings for a/ }));
    expect(screen.getByTestId("unsaved-changes-dialog")).toBeTruthy();
    expect(window.location.pathname).toBe("/settings/session-cards");
  });

  // test-plan #F11
  it("F11: Save writes both tabs; an unconfirmed profile stays unsaved with an error; Discard reverts it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { send, setPrefs } = await renderCards({ global: {}, folders: {} });
    fireEvent.click(gitSwitch());
    fireEvent.click(screen.getByRole("tab", { name: "Focus mode" }));
    const tagsSwitch = () => within(screen.getByTestId("focus-row-tags")).getByRole("switch");
    fireEvent.click(tagsSwitch());
    expect(within(screen.getByTestId("settings-save-bar")).getByText(/2 unsaved changes/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("save-btn"));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send).toHaveBeenCalledWith({ type: "set_card_section_visibility", section: "git", visible: false });
    expect(send.mock.calls.some((c) => c[0].type === "set_focus_profile")).toBe(true);
    act(() => setPrefs({ global: { git: false }, folders: {} })); // Normal confirmed; the profile never is
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await waitFor(() => screen.getByTestId("settings-save-error"));
    expect(screen.getByTestId("settings-save-error").textContent).toContain("session-cards-focus");
    expect(tagsSwitch().getAttribute("aria-checked")).toBe("true"); // on = Show
    fireEvent.click(screen.getByTestId("discard-btn"));
    expect(tagsSwitch().getAttribute("aria-checked")).toBe("false"); // off = Hide
    expect(screen.queryByTestId("nav-dirty-session-cards")).toBeNull();
  });
});
