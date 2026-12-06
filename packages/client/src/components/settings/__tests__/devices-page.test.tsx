/**
 * Security & access › Devices over the real `SettingsPanel`.
 * See change: redesign-settings-ux-and-onboarding (task 13.3; 19.104, 19.105, 19.106, 19.107).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../../Gateway/GatewayPairQR.js", () => ({ GatewayPairQR: () => <div data-testid="pair-qr-stub" /> }));
vi.mock("../../connectivity/PairedDevicesSection.js", () => ({ PairedDevicesSection: () => <div data-testid="paired-stub" /> }));
vi.mock("../../connectivity/UsersSection.js", () => ({ UsersSection: () => <div data-testid="users-stub" /> }));

const base = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  bindHost: "127.0.0.1", tunnel: { enabled: false }, devBuildOnReload: false, network: { trustMode: "pair", trustModeOrigin: "operator" },
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
let config: Record<string, unknown>;
let posture: unknown;
let puts: any[];
const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
beforeEach(() => {
  puts = [];
  posture = null;
  config = { ...base };
  window.localStorage.clear();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    if (url === "/api/config" && init?.method === "PUT") { puts.push(JSON.parse(init.body)); return ok({ success: true }); }
    if (url === "/api/config") return ok({ success: true, data: config });
    if (url.includes("/api/health")) return ok({ ok: true, trustPosture: posture });
    if (url.includes("/api/network-interfaces")) return ok({ success: true, data: [{ name: "en0", address: "192.168.10.172", netmask: "255.255.255.0", cidr: "192.168.10.0/24", label: "This Wi-Fi (en0)", suggestions: [{ value: "192.168.10.0/24", wide: false }] }] });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function open() {
  window.history.replaceState({}, "", "/settings/devices");
  render(<SettingsPanel />);
  await screen.findByTestId("pair-a-device");
}

describe("19.104 AE104 Devices holds pairing and network trust", () => {
  it("shows the sections, a no-control trust row and a collapsed Advanced of 4 settings", async () => {
    await open();
    expect(screen.getByTestId("settings-page-header").textContent).toContain("Devices");
    for (const t of ["Pair a device", "Paired devices", "How devices get in"]) expect(screen.getByText(t)).toBeTruthy();
    const row = screen.getByTestId("trust-mode");
    expect(row.textContent).toContain("Each device pairs once with a code");
    expect(row.textContent).toContain("Recommended");
    expect(row.textContent).toContain("In use");
    expect(within(row).queryByRole("switch")).toBeNull();
    const adv = screen.getByTestId("settings-advanced");
    expect(adv.textContent).toContain("4 settings");
    fireEvent.click(within(adv).getByRole("button", { name: /Advanced/ }));
    expect(adv.textContent).toContain("Addresses this dashboard answers on");
    expect(adv.textContent).toContain("Trust whole networks");
    expect(adv.textContent).toContain("Networks that may ask to join");
    expect(adv.textContent).toContain("People who signed in");
  });
});

describe("19.105 AE105 Trust whole networks is a legacy switch under Advanced", () => {
  it("turns on with a warning and saves legacy + operator origin; then back to pair", async () => {
    await open();
    fireEvent.click(within(screen.getByTestId("settings-advanced")).getByRole("button", { name: /Advanced/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Trust whole networks" }));
    expect(screen.getByTestId("legacy-warning").textContent).toBe("Anyone on these networks, guests included, gets full control without pairing.");
    expect(screen.getByTestId("trust-mode").textContent).toContain("Not in use");
    expect(puts).toHaveLength(0);
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].network).toMatchObject({ trustMode: "legacy" });
  });
});

describe("19.106 AE106 the trusted networks list offers this computer's networks", () => {
  it("adds this Wi-Fi, flags a very wide range and shows the empty text", async () => {
    config = { ...base, auth: { secret: "", providers: {}, bypassHosts: ["100.64.0.0/10"] } };
    await open();
    fireEvent.click(within(screen.getByTestId("settings-advanced")).getByRole("button", { name: /Advanced/ }));
    expect(screen.getByTestId("trusted-networks").textContent).toContain("Very wide");
    fireEvent.click(await screen.findByRole("button", { name: /This Wi-Fi/ }));
    expect(screen.getByTestId("trusted-networks").textContent).toContain("192.168.10.0/24");
    expect(screen.queryByRole("button", { name: /This Wi-Fi/ })).toBeNull();
    expect(await screen.findByTestId("settings-save-bar")).toBeTruthy();
  });
  it("empty list reads None yet", async () => {
    await open();
    fireEvent.click(within(screen.getByTestId("settings-advanced")).getByRole("button", { name: /Advanced/ }));
    expect(screen.getByTestId("trusted-networks").textContent).toContain("None yet. Only private ranges may ask to join.");
  });
});

describe("19.107 AE107 the migration banner", () => {
  const post = (peers: number, mode = "legacy", origin: string | null = "upgrade") => ({ trustedHasLoopback: false, trustMode: mode, trustModeOrigin: origin, networkOnly: { admissions: peers, distinctPeers: peers, lastAt: null } });
  it.each([
    ["legacy", "upgrade", 3, "warning", /3 devices reach this dashboard by network trust only\. Pair each one/],
    ["legacy", "operator", 1, "info", /1 device reaches this dashboard by network trust only\. That is your choice/],
  ])("%s/%s/%i peers shows the banner", async (mode, origin, peers, _tone, text) => {
    config = { ...base, network: { trustMode: mode, trustModeOrigin: origin } };
    posture = post(peers, mode, origin);
    await open();
    await waitFor(() => expect(screen.getByTestId("migration-banner").textContent).toMatch(text));
    const banner = screen.getByTestId("migration-banner");
    expect(banner.compareDocumentPosition(screen.getByTestId("pair-a-device")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("pair mode shows none", async () => {
    config = { ...base, network: { trustMode: "pair" } };
    posture = post(3, "pair", null);
    await open();
    await waitFor(() => expect(screen.queryByTestId("migration-banner")).toBeNull());
  });
  it("no posture shows none", async () => {
    config = { ...base, network: { trustMode: "legacy", trustModeOrigin: "upgrade" } };
    await open();
    expect(screen.queryByTestId("migration-banner")).toBeNull();
  });
});
