/**
 * Security & access › Remote access over the real `SettingsPanel`: the Status landing.
 * See change: redesign-settings-ux-and-onboarding (task 13.3; 19.127).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../../remote-access/RemoteAccessDialog.js", () => ({ RemoteAccessDialog: () => <div data-testid="wizard-stub" /> }));

const base = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  bindHost: "127.0.0.1", tunnel: { enabled: false }, devBuildOnReload: false, network: { trustMode: "pair", trustModeOrigin: "operator" },
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
let config: Record<string, unknown>;
let statusBody: unknown;
let statusOk: boolean;
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
beforeEach(() => {
  config = { ...base };
  statusBody = { status: "inactive" };
  statusOk = true;
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    if (url === "/api/config") return Promise.resolve(new Response(JSON.stringify({ success: true, data: config }), { status: 200, headers: { "content-type": "application/json" } }));
    if (url.includes("/api/health")) return ok({ ok: true });
    if (url.includes("/api/tunnel-status-detail")) return statusOk ? ok(statusBody) : Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve(null) });
    if (url.includes("/api/tunnel/endpoints")) return Promise.resolve(new Response(JSON.stringify({ success: true, data: { endpoints: [] } }), { status: 200, headers: { "content-type": "application/json" } }));
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function open() {
  window.history.replaceState({}, "", "/settings/remote-access");
  render(<SettingsPanel />);
  await screen.findByTestId("remote-status");
}

describe("AE127 Remote access status landing", () => {
  it("AE127: no tunnel reads Off with the plain sentence and Set up remote access; no LAN row", async () => {
    await open();
    const off = await screen.findByTestId("remote-off");
    expect(off.textContent).toContain("Off");
    expect(off.textContent).toContain("Only this computer can open the dashboard.");
    expect(within(off).getByText("Set up remote access")).toBeTruthy();
    expect(screen.queryByText(/Devices on my network/)).toBeNull();
    fireEvent.click(screen.getByTestId("remote-setup-btn"));
    expect(await screen.findByTestId("wizard-stub")).toBeTruthy();
  });
  it("AE127: a connected zrok tunnel reads On with the Public link pill, the link with Copy and Turn off", async () => {
    config = { ...base, tunnel: { enabled: true } };
    statusBody = { status: "active", url: "https://robson-home.shares.zrok.io", connectedProviders: ["zrok"] };
    await open();
    const on = await screen.findByTestId("remote-on");
    expect(on.textContent).toContain("Public link");
    expect(within(on).getByText("Turn off")).toBeTruthy();
    const link = screen.getByTestId("remote-link");
    expect(link.textContent).toContain("https://robson-home.shares.zrok.io");
    expect(within(link).getByRole("button", { name: /Copy link/ })).toBeTruthy();
    fireEvent.click(within(on).getByText("Turn off"));
    expect((await screen.findByTestId("settings-save-bar")).textContent).toContain("1 unsaved change");
  });
  it("AE127: no second pairing view: no QR, copy-string or approval control, even under Advanced", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: /^Advanced/ }));
    await screen.findByTestId("gateway-page");
    for (const id of ["gateway-pair-qr", "gateway-pair-copystring", "gateway-pair-approve-btn", "gateway-pair-confirm-input", "gateway-qr-canvas"]) expect(screen.queryByTestId(id)).toBeNull();
  });
  it("AE127: a network admitted without sign-in shows a warning with a link to Devices", async () => {
    config = { ...base, trustedNetworks: ["192.168.16.0/24"] };
    await open();
    const warn = await screen.findByTestId("remote-nets-warning");
    expect(warn.textContent).toContain("1 network is admitted without sign-in.");
    fireEvent.click(within(warn).getByRole("button", { name: /Devices › Advanced/ }));
    await waitFor(() => expect(window.location.pathname).toBe("/settings/devices"));
  });
  it("AE127: a failed read says Unknown with Retry, never Off", async () => {
    statusOk = false;
    await open();
    await screen.findByTestId("status-load");
    expect(screen.queryByTestId("remote-off")).toBeNull();
    expect(screen.getByTestId("status-load-retry")).toBeTruthy();
  });
});
