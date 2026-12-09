/**
 * System pages (Server, pi, Developer, Other dashboards) over the real `SettingsPanel`.
 * Test names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (tasks 14.1-14.3).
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

const baseConfig = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};

type Call = { url: string; method?: string; body?: any };
let calls: Call[];
let restartPending: boolean;
const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  calls = [];
  restartPending = false;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url === "/api/config" && !init?.method) {
      return ok({ success: true, data: restartPending ? { ...baseConfig, reachability: { resolvedBindHost: "127.0.0.1", pendingBindHost: "0.0.0.0", unreachable: [] }, bindHost: "0.0.0.0" } : baseConfig });
    }
    if (url === "/api/restart") return ok({ success: true });
    if (url.includes("/api/health")) {
      return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z", piRuntime: { spawnVersion: "1.6.0", moduleVersion: "1.6.0", consumerDiverged: false, consumerMessage: null } });
    }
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
}

describe("19.17 AE17 Server header and 19.34 AE34 Restart lives on System › Server", () => {
  it("AE17: Server title, one-sentence description and breadcrumb", async () => {
    await open("/settings/server");
    const content = await screen.findByTestId("settings-content");
    expect(within(content).getByRole("heading", { name: "Server", level: 2 })).toBeTruthy();
    expect(content.textContent).toContain("How the dashboard server listens, how much memory it may use, and when it stops.");
    expect(screen.getByTestId("settings-header").textContent).toContain("System");
  });

  it("AE34: no Restart in the overlay header; Server opens with the Restart server row, one POST /api/restart", async () => {
    await open("/settings/server");
    const content = await screen.findByTestId("settings-content");
    const btn = await within(content).findByTestId("settings-restart-button");
    expect(within(screen.getByTestId("settings-header")).queryByTestId("settings-restart-button")).toBeNull();
    expect(btn.getAttribute("data-restart-pending")).toBe("false");
    expect(within(content).getByText("Restart server", { selector: "span" })).toBeTruthy();
    // settings-hotfix 1.6: the Restart section is the first thing on the page, before Ports.
    const ports = within(content).getByText("Ports");
    expect(btn.compareDocumentPosition(ports) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(btn);
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/restart")).toHaveLength(1));
  });

  // See change: settings-hotfix (test-plan #H4).
  it("H4: the first Server section is Restart; no signal means no pending state or dot", async () => {
    await open("/settings/server");
    const content = await screen.findByTestId("settings-content");
    const btn = await within(content).findByTestId("settings-restart-button");
    const firstSection = content.querySelector("section");
    expect(firstSection?.contains(btn)).toBe(true);
    expect(within(firstSection as HTMLElement).getByRole("heading", { name: "Restart" })).toBeTruthy();
    expect(btn.getAttribute("data-restart-pending")).toBe("false");
    expect(within(content).queryByTestId("settings-restart-pending-dot")).toBeNull();
  });

  it("H4: a saved restart-requiring change marks the button pending with the dot", async () => {
    restartPending = true;
    await open("/settings/server");
    const btn = await screen.findByTestId("settings-restart-button");
    expect(btn.getAttribute("data-restart-pending")).toBe("true");
    expect(within(btn).getByTestId("settings-restart-pending-dot")).toBeTruthy();
  });

  it("H4: Developer reads 'Developer' / 'Tools for building pi and its add-ons.' with no banner", async () => {
    await open("/settings/developer");
    const content = await screen.findByTestId("settings-content");
    expect(within(content).getByRole("heading", { name: "Developer", level: 2 })).toBeTruthy();
    expect(content.textContent).toContain("Tools for building pi and its add-ons.");
    expect(content.textContent).not.toContain("For development only");
    expect(content.querySelector("[data-testid=dev-note], [role=note]")).toBeNull();
  });

  it("AE34: the pending-restart dot shows on the button when the saved bind host differs", async () => {
    restartPending = true;
    await open("/settings/server");
    const btn = await screen.findByTestId("settings-restart-button");
    expect(btn.getAttribute("data-restart-pending")).toBe("true");
    expect(within(btn).getByTestId("settings-restart-pending-dot")).toBeTruthy();
  });

  it("AE17: port line names the saved web port, idle-for row only while idle shutdown is on", async () => {
    window.history.replaceState({}, "", "/settings/server");
    await open("/settings/server");
    expect((await screen.findByTestId("server-serving-line")).textContent).toBe("Serving on :8000");
    expect(screen.queryByTestId("server-idle-seconds")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Stop the server when idle" }));
    expect(screen.getByTestId("server-idle-seconds")).toBeTruthy();
  });
});

describe("19.33 AE33 System › pi opens with the pi runtime card", () => {
  it("first section is Pi runtime with the version; Change… opens the picker in place; no Save bar", async () => {
    await open("/settings/pi");
    const card = await screen.findByTestId("pi-runtime-card");
    expect(screen.getByRole("region", { name: "Pi runtime" })).toBe(card);
    await waitFor(() => expect(card.textContent).toContain("pi 1.6.0"));
    expect(screen.getByTestId("settings-content").querySelector("section")).toBe(card);
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    const before = window.location.pathname;
    fireEvent.click(within(card).getByRole("button", { name: "Change…" }));
    expect(await within(card).findByTestId("pi-runtime-section")).toBeTruthy();
    expect(window.location.pathname).toBe(before);
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });
});
