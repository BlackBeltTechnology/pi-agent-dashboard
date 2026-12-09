/**
 * Settings never dead-ends on a missing local proof: a refused config load shows the lockout screen.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; 19.187).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));

const refused = () => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: "network_not_allowed", reason: "local_proof_required" }) });
beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url === "/api/config" || url.includes("/api/models") || url.includes("/api/providers")) return refused();
    if (url.endsWith("/api/plugins")) return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, plugins: [] }) });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AX13 No dead end from Settings", () => {
  it("AX13: a refused config load shows the lockout screen and never 'Failed to load settings'", async () => {
    window.history.replaceState({}, "", "/settings/server");
    render(<SettingsPanel />);
    expect(await screen.findByRole("heading", { name: "Open the dashboard on this computer" })).toBeTruthy();
    expect(screen.getByTestId("lock-command").textContent).toBe("pi-dashboard open");
    expect(screen.queryByText("Failed to load settings")).toBeNull();
    expect(screen.queryByTestId("settings-load-error")).toBeNull();
  });
});
