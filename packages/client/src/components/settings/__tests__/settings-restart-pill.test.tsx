/**
 * Header "Dashboard restart needed" pill: a pure render of the three existing restart signals
 * (saved bind host pending, save outcome `restart`, plugin toggle `restartRequired`), shown on every
 * page, replacing the old "Esc to close" hint. Test-plan #H1-#H3.
 * See change: settings-hotfix (tasks 1.1-1.3).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

const sig = vi.hoisted(() => ({ plugin: false }));
vi.mock("../../../hooks/usePluginToggle.js", async () => {
  const actual = await vi.importActual<typeof import("../../../hooks/usePluginToggle.js")>("../../../hooks/usePluginToggle.js");
  return { ...actual, usePluginToggle: (list: any) => ({ ...actual.usePluginToggle(list), restartRequired: sig.plugin }) };
});
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));

const baseConfig = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
let calls: { url: string; method?: string }[];
let bindPending: boolean;
let putRestart: boolean;

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  calls = [];
  bindPending = false;
  putRestart = false;
  sig.plugin = false;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    calls.push({ url, method: init?.method });
    if (url === "/api/config" && !init?.method) {
      return ok({ success: true, data: bindPending ? { ...baseConfig, reachability: { resolvedBindHost: "127.0.0.1", pendingBindHost: "0.0.0.0", unreachable: [] } } : baseConfig });
    }
    if (url === "/api/config" && init?.method === "PUT") return ok({ success: true, restartRequired: putRestart });
    if (url === "/api/restart") return ok({ success: true });
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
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
  await screen.findByTestId("settings-content");
}
const pill = () => screen.queryByTestId("settings-restart-pill");
async function saveWithRestart() {
  putRestart = true;
  const input = await screen.findByTestId("editor-large-file-limit-input");
  fireEvent.change(input, { target: { value: "123" } });
  fireEvent.click(await screen.findByTestId("save-btn"));
  await screen.findByTestId("settings-saved-restart");
}

describe("H1 pill follows exactly the three restart signals, on every page", () => {
  const combos = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({ bind: !!(n & 1), save: !!(n & 2), plugin: !!(n & 4) }));
  for (const { bind, save, plugin } of combos) {
    it(`bind=${bind} save=${save} plugin=${plugin}`, async () => {
      bindPending = bind;
      sig.plugin = plugin;
      const expected = bind || save || plugin;
      // Save outcome needs a Chat-page edit; check the signal there, then Server.
      await open("/settings/chat");
      if (save) await saveWithRestart();
      await waitFor(() => expect(!!pill()).toBe(expected));
      if (expected) {
        expect(pill()!.textContent).toContain("Dashboard restart needed");
        expect(within(pill()!).getByRole("button", { name: "Restart now" })).toBeTruthy();
      }
      cleanup();
      if (!save) {
        await open("/settings/server");
        await waitFor(() => expect(!!pill()).toBe(expected));
      }
    });
  }
});

describe("H2 save-outcome pill clears with the outcome; bind-host pill stays", () => {
  it("(a) a later save replaces the outcome", async () => {
    await open("/settings/chat");
    await saveWithRestart();
    await waitFor(() => expect(pill()).toBeTruthy());
    putRestart = false;
    fireEvent.change(await screen.findByTestId("editor-large-file-limit-input"), { target: { value: "45" } });
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(pill()).toBeNull());
  });
  it("(b) Discard clears it", async () => {
    await open("/settings/chat");
    await saveWithRestart();
    await waitFor(() => expect(pill()).toBeTruthy());
    fireEvent.change(await screen.findByTestId("editor-large-file-limit-input"), { target: { value: "78" } });
    fireEvent.click(await screen.findByRole("button", { name: /discard/i }));
    await waitFor(() => expect(pill()).toBeNull());
  });
  it("(c) bind host pending keeps the pill after a later save", async () => {
    bindPending = true;
    await open("/settings/chat");
    await saveWithRestart();
    putRestart = false;
    fireEvent.change(await screen.findByTestId("editor-large-file-limit-input"), { target: { value: "45" } });
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(2));
    expect(pill()).toBeTruthy();
  });
});

describe("H3 Restart now and no Esc hint", () => {
  it("(a) Restart now POSTs /api/restart exactly once", async () => {
    bindPending = true;
    await open("/settings/chat");
    await waitFor(() => expect(pill()).toBeTruthy());
    await act(async () => { fireEvent.click(within(pill()!).getByRole("button", { name: "Restart now" })); });
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/restart" && c.method === "POST")).toHaveLength(1));
  });
  it("(b) no signal: no Esc hint, no pill, nothing in the slot", async () => {
    await open("/settings/chat");
    expect(screen.queryByTestId("settings-esc-hint")).toBeNull();
    expect(screen.queryByText("Esc to close")).toBeNull();
    expect(pill()).toBeNull();
  });
});
