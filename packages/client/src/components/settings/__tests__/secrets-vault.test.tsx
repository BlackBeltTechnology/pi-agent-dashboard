/**
 * Secrets › the vault over the real `SettingsPanel`: the old /settings/vault URL lands on Secrets, the
 * page header names it in plain words, and no value is ever shown or copyable.
 * See change: redesign-settings-ux-and-onboarding (task 13.3; 19.111).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";
import { makeOverview, ok, stubVaultFetch } from "../vault/__tests__/vault-fixtures.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));

const config = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  bindHost: "127.0.0.1", tunnel: { enabled: false }, devBuildOnReload: false,
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
const SECRET = "ghp_4Kc9Zt1xQm7vB2Lr";

beforeEach(() => {
  window.localStorage.clear();
  stubVaultFetch({
    overview: () => makeOverview({ accounts: [{ id: "a1", provider: "github", kind: "key", namespace: "user", label: "GitHub" }] }),
    handler: (c) => {
      if (c.url === "/api/config" && c.method === "GET") return ok(config);
      if (c.url.includes("/api/health")) return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" } });
      if (c.url.endsWith("/api/plugins")) return new Response(JSON.stringify({ success: true, plugins: [] }), { headers: { "content-type": "application/json" } });
      return undefined;
    },
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("AE111 Secrets", () => {
  it("AE111: /settings/vault replaces itself with /settings/secrets; the header says Secrets; no value, Reveal or Copy exists", async () => {
    window.history.replaceState({}, "", "/settings/vault");
    render(<SettingsPanel />);
    await waitFor(() => expect(window.location.pathname).toBe("/settings/secrets"));
    const header = await screen.findByTestId("settings-page-header");
    expect(header.textContent).toContain("Secrets");
    expect(header.textContent).toContain("Passwords and keys the dashboard keeps for you.");
    fireEvent.click(await screen.findByTestId("vault-tab-accounts"));
    const row = await screen.findByTestId("vault-account-a1");
    expect(within(row).queryByText(/Reveal|Copy/i)).toBeNull();
    expect(within(row).queryByRole("button", { name: /Reveal|Copy/i })).toBeNull();
    const vault = screen.getByTestId("vault-section");
    expect(vault.querySelectorAll("input[type=password]")).toHaveLength(0);
    expect(vault.textContent).not.toContain(SECRET);
    expect(screen.queryByText("Credential vault")).toBeNull();
  });
});
