/**
 * Security & access › Remote access over the real `SettingsPanel`: the Devices section (pairing, waiting
 * requests, migration banner) and the network-trust controls inside the "On my Wi-Fi" card. Moved from the
 * retired Devices page test. See change: redesign-settings-ux-and-onboarding (task 13.3; 19.104-19.107, AE109, AE110, AE195);
 * settings-hotfix (task 9.11).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pairingApprovalStore } from "../../../lib/pairing/pairing-approval-store.js";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../../Gateway/GatewayPairQR.js", () => ({ GatewayPairQR: () => <div data-testid="pair-qr-stub" /> }));
vi.mock("../../connectivity/PairedDevicesSection.js", () => ({ PairedDevicesSection: () => <div data-testid="paired-stub" /> }));
vi.mock("../../connectivity/UsersSection.js", () => ({ UsersSection: () => <div data-testid="users-stub" /> }));
const { approvePending, denyPending, getGatewayEndpoints } = vi.hoisted(() => ({ approvePending: vi.fn(), denyPending: vi.fn(), getGatewayEndpoints: vi.fn() }));
vi.mock("../../../lib/pairing/pairing-approval-api.js", async (orig) => ({ ...(await orig<typeof import("../../../lib/pairing/pairing-approval-api.js")>()), approvePending, denyPending }));
vi.mock("../../../lib/gateway/gateway-endpoints.js", async (orig) => ({ ...(await orig<typeof import("../../../lib/gateway/gateway-endpoints.js")>()), getGatewayEndpoints }));

const reach = (host: string) => ({ resolvedBindHost: host, pendingBindHost: host, unreachable: [], bindHostSource: "config" });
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
  window.history.replaceState({}, "", "/settings/remote-access");
  render(<SettingsPanel />);
  await screen.findByTestId("pair-a-device");
}
/** The trust controls live in the expanded "On my Wi-Fi" card. */
async function openWifi() {
  await open();
  fireEvent.click(screen.getByTestId("remote-access-card-wifi-toggle"));
  await screen.findByTestId("trust-mode");
}

describe("19.104 AE104 Remote access holds pairing and, in On my Wi-Fi, network trust", () => {
  it("shows the Devices sections after the cards and a no-control trust row inside On my Wi-Fi; no Advanced of trust settings", async () => {
    await openWifi();
    expect(screen.getByTestId("settings-page-header").textContent).toContain("Remote access");
    for (const t of ["Pair a device", "Paired devices"]) expect(within(screen.getByTestId("remote-devices")).getAllByText(new RegExp(`^${t}`)).length).toBeGreaterThan(0);
    const row = screen.getByTestId("trust-mode");
    expect(within(screen.getByTestId("remote-access-card-wifi")).getByTestId("trust-mode")).toBe(row);
    expect(row.textContent).toContain("Each device pairs once with a code");
    expect(row.textContent).toContain("Recommended");
    expect(row.textContent).toContain("In use");
    expect(within(row).queryByRole("switch")).toBeNull();
    const wifi = screen.getByTestId("remote-access-card-wifi");
    for (const t of ["Addresses this dashboard answers on", "Trust whole networks", "Networks that may ask to join"]) expect(wifi.textContent).toContain(t);
    expect(screen.getByTestId("remote-devices").textContent).toContain("People who signed in");
    expect(screen.getByTestId("settings-advanced").textContent).not.toContain("Trust whole networks");
  });
});

describe("Devices section header action", () => {
  it("a primary 'Pair a device' button in the section header brings the pairing view into view and focuses it", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.getAttribute("data-testid") ?? ""); };
    await open();
    const header = screen.getByRole("heading", { name: "Devices", level: 2 }).parentElement as HTMLElement;
    const btn = within(header).getByRole("button", { name: "Pair a device" });
    expect(btn.className).toContain("bg-[var(--accent-solid)]");
    fireEvent.click(btn);
    expect(scrolled).toContain("pair-a-device-view");
    expect(document.activeElement).toBe(screen.getByTestId("pair-a-device-view"));
    // The pairing view stays in place, first in the section after the banner.
    const devices = screen.getByTestId("remote-devices");
    expect(devices.querySelector('[data-testid="pair-a-device"]')).toBeTruthy();
  });
});

describe("19.105 AE105 Trust whole networks is a legacy switch under Advanced", () => {
  it("turns on with a warning and saves legacy + operator origin; then back to pair", async () => {
    await openWifi();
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
    await openWifi();
    expect(screen.getByTestId("trusted-networks").textContent).toContain("Very wide");
    fireEvent.click(await screen.findByRole("button", { name: /This Wi-Fi/ }));
    expect(screen.getByTestId("trusted-networks").textContent).toContain("192.168.10.0/24");
    expect(screen.queryByRole("button", { name: /This Wi-Fi/ })).toBeNull();
    expect(await screen.findByTestId("settings-save-bar")).toBeTruthy();
  });
  it("empty list reads None yet", async () => {
    await openWifi();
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

describe("AE109 AE110 AE195 pairing a device", () => {
  const phoneBase = () => { config = { ...base, bindHost: "0.0.0.0", reachability: reach("0.0.0.0") }; };
  beforeEach(() => {
    approvePending.mockReset();
    denyPending.mockReset().mockResolvedValue({ ok: true });
    getGatewayEndpoints.mockReset().mockResolvedValue([{ kind: "lan", url: "http://192.168.16.204:8000" }]);
    pairingApprovalStore.setPending([]);
  });
  afterEach(() => pairingApprovalStore.setPending([]));

  it("AE109: a waiting device is approved only by typing its code; a wrong code leaves it pending", async () => {
    phoneBase();
    approvePending.mockResolvedValue({ ok: false, error: "mismatch", attemptsLeft: 4 });
    await open();
    await act(async () => { pairingApprovalStore.setPending([{ pendingId: "p1", userAgent: "Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140.0 Mobile", createdAt: Date.now(), expiresAt: Date.now() + 60_000, attemptsLeft: 5, provenance: "qr" }]); });
    const row = await screen.findByTestId("pairing-waiting-row");
    fireEvent.click(within(row).getByTestId("pairing-waiting-review"));
    const notice = screen.getByTestId("pair-request");
    expect(notice.textContent).toMatch(/wants to join\./);
    expect(within(notice).getByLabelText("Code shown on the device")).toBeTruthy();
    expect(within(notice).getByText("Reject")).toBeTruthy();
    const approve = within(notice).getByTestId("pair-approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.click(approve);
    expect(approvePending).not.toHaveBeenCalled();
    fireEvent.change(within(notice).getByLabelText("Code shown on the device"), { target: { value: "4821 7731" } });
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(approvePending).toHaveBeenCalledWith("p1", "48217731"));
    expect((await screen.findByTestId("pair-request-message")).textContent).toContain("does not match");
    expect(screen.getByTestId("pairing-waiting-row")).toBeTruthy();
  });

  it("AE110: the LAN switch reads Off, turns On with the request page + Copy, and writes only on Save", async () => {
    phoneBase();
    await openWifi();
    const row = screen.getByTestId("lan-requests");
    expect(row.textContent).toContain("Let devices on this network ask to join");
    expect(screen.getByTestId("lan-requests-state").textContent).toBe("Off");
    fireEvent.click(within(row).getByRole("switch", { name: "Let devices on this network ask to join" }));
    expect(screen.getByTestId("lan-requests-state").textContent).toBe("On");
    const urls = await screen.findByTestId("request-urls");
    expect(urls.textContent).toContain("http://192.168.16.204:8000/pair?request");
    expect(within(urls).getByRole("button", { name: /Copy/ })).toBeTruthy();
    expect(puts).toHaveLength(0);
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].pairing).toMatchObject({ acceptLanRequests: true });
  });

  it("AE195: with no reachable address Pair a device offers Set up On my Wi-Fi, which expands that card", async () => {
    await open();
    const notice = await screen.findByTestId("pair-unreachable");
    expect(notice.textContent).toContain("Other devices can't reach this dashboard yet. It only listens on this computer.");
    expect(screen.getByTestId("pair-localhost-note").textContent).toContain("http://localhost");
    expect(screen.queryByTestId("pair-qr-stub")).toBeNull();
    fireEvent.click(within(notice).getByRole("button", { name: /Set up On my Wi-Fi/ }));
    await screen.findByTestId("remote-access-card-wifi-steps");
    expect(window.location.pathname).toBe("/settings/remote-access");
  });
});
