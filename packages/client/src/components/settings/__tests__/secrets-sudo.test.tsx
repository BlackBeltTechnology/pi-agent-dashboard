/**
 * Secrets › Sudo: how long sudo is remembered, bounded to 1 hour.
 * See change: redesign-settings-ux-and-onboarding (task 13.3; 19.115).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }),
}));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../pages/lazy-parts.js", async () => {
  const actual = await vi.importActual<typeof import("../pages/lazy-parts.js")>("../pages/lazy-parts.js");
  return { ...actual, VaultSection: () => null };
});

const config = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  bindHost: "127.0.0.1", tunnel: { enabled: false }, devBuildOnReload: false,
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
let puts: any[];
const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
beforeEach(() => {
  puts = [];
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    if (url === "/api/config" && init?.method === "PUT") { puts.push(JSON.parse(init.body)); return ok({ success: true }); }
    if (url === "/api/config") return ok({ success: true, data: config });
    if (url.includes("/api/health")) return ok({ ok: true });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("19.115 AE115 Secrets shows how long sudo is remembered", () => {
  it("reads 5 minutes with a note, offers at most 1 hour, and Ask every time saves 0 with no note", async () => {
    window.history.replaceState({}, "", "/settings/secrets");
    render(<SettingsPanel />);
    const select = (await screen.findByTestId("sudo-credential-cache-minutes")) as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent).toBe("5 minutes");
    expect(screen.getByTestId("sudo-grace").textContent).toContain("Next prompt after 5 minutes.");
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["Ask every time", "5 minutes", "15 minutes", "30 minutes", "1 hour"]);
    fireEvent.change(select, { target: { value: "0" } });
    expect(screen.getByTestId("sudo-grace").textContent).not.toContain("Next prompt");
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].sudoCredentialPrompt.cacheMinutes).toBe(0);
  });
});

describe("Secrets › Advanced keeps the sudo switch and answer window (ui-plan §3: Sudo credential → Secrets)", () => {
  it("turns the prompt off and sets the answer window through Save", async () => {
    window.history.replaceState({}, "", "/settings/secrets");
    render(<SettingsPanel />);
    await screen.findByTestId("sudo-credential-cache-minutes");
    fireEvent.click(screen.getByRole("button", { name: /Advanced/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Ask for sudo passwords in the dashboard" }));
    fireEvent.change(screen.getByTestId("sudo-credential-timeout"), { target: { value: "60" } });
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].sudoCredentialPrompt).toMatchObject({ enabled: false, timeoutMs: 60000 });
  });
});
