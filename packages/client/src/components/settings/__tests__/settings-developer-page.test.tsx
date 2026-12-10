/**
 * System › Developer shows no "For development only" banner (test-plan #H4, Developer half).
 * See change: settings-hotfix (task 8.6).
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
const baseConfig = { port: 8000, piPort: 9999, autoStart: true, autoShutdown: false, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "", tunnel: { enabled: false }, devBuildOnReload: false, memoryLimits: {} };

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    if (url === "/api/config" && !init?.method) return ok({ success: true, data: baseConfig });
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("H4 Developer page has no warning banner", () => {
  it("renders the Build section without dev-note / 'For development only'", async () => {
    window.history.replaceState({}, "", "/settings/developer");
    render(<SettingsPanel />);
    await screen.findByTestId("dev-build");
    await waitFor(() => expect(screen.getByTestId("dev-build-on-reload")).toBeTruthy());
    expect(screen.queryByTestId("dev-note")).toBeNull();
    expect(screen.getByTestId("settings-content").textContent).not.toContain("For development only");
  });
});
