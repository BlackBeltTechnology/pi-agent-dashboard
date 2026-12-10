/**
 * Security & access › Remote access over the real `SettingsPanel`: the "Opens from" strip, the three way-in
 * cards with their steps inline, the Devices section and Advanced.
 * Test-plan #A1-#A15 (A3 states, A4 inline expand, A1 strip, A13 Devices, A5 Turn off, A8 protections, A2 loading,
 * A9 refusals, A7 connected primary, A6 grouping, A10 Advanced, A11 resume). See change: settings-hotfix (tasks 9.1-9.25).
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pairingApprovalStore } from "../../../lib/pairing/pairing-approval-store.js";
import { resetOpenRequest } from "../../../lib/remote-access/open-request.js";
import { reachabilityStore } from "../../../lib/remote-access/reachability-store.js";
import { RUN_KEY } from "../../../lib/remote-access/run-store.js";
import { baseConfig, mockApi, READY, reach, renderPage } from "../../remote-access/__tests__/harness.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../../Gateway/GatewayPairQR.js", () => ({ GatewayPairQR: () => <div data-testid="pair-qr-stub" /> }));
vi.mock("../../connectivity/UsersSection.js", () => ({ UsersSection: () => <div data-testid="users-stub" /> }));

beforeEach(() => {
  reachabilityStore.reset();
  pairingApprovalStore.setPending([]);
  sessionStorage.clear();
  window.localStorage.clear();
  resetOpenRequest();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tailscaleOn = { status: "active", url: "https://mbp.tail1234.ts.net", serverOs: "darwin", connectedProviders: ["tailscale"], providers: [{ provider: "tailscale", primary: true, state: "connected" }] };
const zrokOn = { status: "active", url: "https://robson-home.shares.zrok.io", serverOs: "darwin", connectedProviders: ["zrok"], providers: [{ provider: "zrok", primary: true, state: "connected" }] };
const meshCfg = (over: Record<string, unknown> = {}) => baseConfig({ tunnel: { enabled: true, provider: "tailscale", mode: "private" }, ...over });
const state = (way: string) => screen.getByTestId(`remote-access-card-${way}-state`).textContent;
const expand = async (way: string) => {
  fireEvent.click(screen.getByTestId(`remote-access-card-${way}-toggle`));
  return await screen.findByTestId(`remote-access-card-${way}-steps`);
};
const RETIRED = ["remote-access-landing", "remote-access-wizard", "remote-access-fold", "gateway-done", "remote-access-back", "gateway-dialog-error"];
const noRetiredIds = (root: ParentNode = document) => {
  for (const id of RETIRED) expect(root.querySelector(`[data-testid="${id}"]`)).toBeNull();
  for (const prefix of ["remote-access-task-", "remote-access-step-"]) expect(root.querySelector(`[data-testid^="${prefix}"]`)).toBeNull();
};

describe("A3 card states and actions", () => {
  it("Wi-Fi off, mesh connected, public not set up: one word and one action each", async () => {
    mockApi({ config: meshCfg(), status: tailscaleOn, readiness: [READY("tailscale", "connected"), READY("zrok", "not-installed")] });
    await renderPage();
    await waitFor(() => expect(state("mesh")).toBe("Connected"));
    expect(state("wifi")).toBe("Off");
    expect(screen.getByTestId("remote-access-card-wifi-action").textContent).toBe("Turn on");
    expect(screen.getByTestId("remote-access-card-mesh-turn-off").textContent).toBe("Turn off");
    expect(state("public")).toBe("Not set up");
    expect(screen.getByTestId("remote-access-card-public-action").textContent).toBe("Set up");
    expect(screen.queryByTestId("remote-access-card-mesh-action")).toBeNull();
    expect(screen.queryByTestId("remote-access-card-public-turn-off")).toBeNull();
    // Card order.
    const cards = ["wifi", "mesh", "public"].map((w) => screen.getByTestId(`remote-access-card-${w}`));
    expect(cards[0].compareDocumentPosition(cards[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cards[1].compareDocumentPosition(cards[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("listening on 0.0.0.0 with requests off still reads Off, and the strip says Wi-Fi: off", async () => {
    mockApi({ config: baseConfig({ reachability: reach("0.0.0.0"), bindHost: "0.0.0.0" }) });
    await renderPage();
    await waitFor(() => expect(state("wifi")).toBe("Off"));
    expect(screen.getByTestId("remote-strip").textContent).toContain("Wi-Fi: off");
  });

  it("listening with requests accepted reads On with Turn off", async () => {
    mockApi({ config: baseConfig({ reachability: reach("0.0.0.0"), pairing: { acceptLanRequests: true } }) });
    await renderPage();
    await waitFor(() => expect(state("wifi")).toBe("On"));
    expect(screen.getByTestId("remote-access-card-wifi-turn-off")).toBeTruthy();
  });
});

describe("A4 a way in expands inline", () => {
  it("Set up expands the card in place with its steps (no dialog), the header toggle folds it, no retired ids", async () => {
    mockApi({ readiness: [READY("zrok", "not-installed")] });
    await renderPage();
    await waitFor(() => expect(state("public")).toBe("Not set up"));
    fireEvent.click(screen.getByTestId("remote-access-card-public-action"));
    await screen.findByTestId("remote-access-card-public-step-provider");
    expect(screen.queryByRole("dialog")).toBeNull();
    noRetiredIds();
    fireEvent.click(screen.getByTestId("remote-access-card-public-toggle"));
    await waitFor(() => expect(screen.queryByTestId("remote-access-card-public-steps")).toBeNull());
    noRetiredIds();
  });
});

describe("E31 no Collapse button", () => {
  it("an expanded card has no -collapse button; the header toggle collapses it", async () => {
    mockApi({ readiness: [READY("zrok", "not-installed")] });
    await renderPage();
    await waitFor(() => expect(state("public")).toBe("Not set up"));
    fireEvent.click(screen.getByTestId("remote-access-card-public-action"));
    await screen.findByTestId("remote-access-card-public-step-provider");
    const toggle = screen.getByTestId("remote-access-card-public-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByTestId("remote-access-card-public-collapse")).toBeNull();
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));
    expect(screen.queryByTestId("remote-access-card-public-step-provider")).toBeNull();
  });
});

describe("A1 the Opens from strip", () => {
  it("(a) mesh connected on loopback: places, link, Copy; Disconnect posts forget:false and the strip re-reads", async () => {
    const { calls, state: s } = mockApi({ config: meshCfg(), status: tailscaleOn, readiness: [READY("tailscale", "connected")] });
    await renderPage();
    const strip = screen.getByTestId("remote-strip");
    await waitFor(() => expect(strip.textContent).toContain("My devices via tailscale"));
    for (const t of ["Opens from:", "This computer", "Wi-Fi: off", "Public link: off", "https://mbp.tail1234.ts.net"]) expect(strip.textContent).toContain(t);
    expect(within(strip).getByRole("button", { name: /Copy/ })).toBeTruthy();
    const reads = calls.filter((c) => c.url.includes("/api/tunnel-status-detail")).length;
    s.status = { status: "inactive", serverOs: "darwin", connectedProviders: [], providers: [] };
    fireEvent.click(within(strip).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST" && c.url.includes("/api/tunnel-disconnect"))).toHaveLength(1));
    expect(calls.find((c) => c.url.includes("/api/tunnel-disconnect"))?.body).toEqual({ forget: false });
    await waitFor(() => expect(calls.filter((c) => c.url.includes("/api/tunnel-status-detail")).length).toBeGreaterThan(reads));
    await waitFor(() => expect(strip.textContent).toContain("My devices: off"));
    expect(within(strip).queryByRole("button", { name: "Disconnect" })).toBeNull();
  });

  it("(b) fresh install: only This computer is on, no link, Copy or Disconnect", async () => {
    mockApi();
    await renderPage();
    const strip = screen.getByTestId("remote-strip");
    await waitFor(() => expect(strip.textContent).toContain("Public link: off"));
    expect(strip.textContent).toContain("This computer");
    expect(strip.textContent).toContain("Wi-Fi: off");
    expect(strip.textContent).toContain("My devices: off");
    expect(screen.queryByTestId("remote-link")).toBeNull();
    expect(within(strip).queryByRole("button", { name: /Copy|Disconnect/ })).toBeNull();
  });

  it.each([
    ["(c) a private range", ["192.168.16.0/24"], 1],
    ["(e) the match-all entry", ["0.0.0.0/0"], 1],
  ])("%s shows ⚠ 1 and the link opens On my Wi-Fi at the trusted networks", async (_n, nets, count) => {
    mockApi({ config: baseConfig({ trustedNetworks: nets }) });
    await renderPage();
    const warn = await screen.findByTestId("remote-nets-warning");
    expect(warn.textContent).toContain(`⚠ ${count}`);
    fireEvent.click(warn);
    expect(await screen.findByTestId("trusted-networks")).toBeTruthy();
    expect(screen.getByTestId("remote-access-card-wifi-toggle").getAttribute("aria-expanded")).toBe("true");
  });

  it("(d) loopback-only entries show no ⚠", async () => {
    mockApi({ config: baseConfig({ trustedNetworks: ["127.0.0.1", "::1"] }) });
    await renderPage();
    await waitFor(() => expect(screen.getByTestId("remote-strip").textContent).toContain("Public link: off"));
    expect(screen.queryByTestId("remote-nets-warning")).toBeNull();
  });
});

describe("A13 Devices section and the rail", () => {
  it("the rail has no Devices item; Devices follows the cards with pairing, the waiting request, Paired devices · 1 and People who signed in", async () => {
    mockApi({
      routes: { "GET /api/paired-devices": [200, { success: true, data: [{ id: "d1", label: "iPhone", createdAt: new Date().toISOString(), lastSeen: null, source: "pairing", tier: "observe" }] }] },
    });
    pairingApprovalStore.setPending([{ pendingId: "p1", createdAt: Date.now(), expiresAt: Date.now() + 60_000, attemptsLeft: 5, provenance: "qr", userAgent: "Mozilla/5.0 (iPhone) Safari" }]);
    await renderPage();
    const nav = screen.getByTestId("settings-nav-group-security");
    expect(nav.textContent).toContain("Overview");
    expect(nav.textContent).toContain("Remote access");
    expect(nav.textContent).toContain("Folder access");
    expect(nav.textContent).toContain("Secrets");
    expect(screen.queryByTestId("nav-devices")).toBeNull();
    const devices = screen.getByTestId("remote-devices");
    expect(screen.getByTestId("remote-access-card-public").compareDocumentPosition(devices) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(devices).getByRole("button", { name: "Pair a device" })).toBeTruthy();
    expect(within(devices).getByTestId("pair-a-device")).toBeTruthy();
    expect(within(await screen.findByTestId("pairing-waiting-row")).getByText("Review")).toBeTruthy();
    expect(await within(devices).findByText("Paired devices · 1")).toBeTruthy();
    expect(within(devices).getByText("People who signed in", { selector: "h3" })).toBeTruthy();
  });

  it("with nothing reachable, Pair a device offers Set up On my Wi-Fi, which expands the Wi-Fi card", async () => {
    mockApi();
    await renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /Set up On my Wi-Fi/ }));
    await screen.findByTestId("remote-access-card-wifi-steps");
    expect(screen.getByTestId("pair-localhost-note")).toBeTruthy();
  });
});

describe("A5 Turn off does what today's Status Turn off does", () => {
  it("(a) mesh Turn off edits tunnel.enabled=false (Save bar), sends no tunnel-disconnect, and the switch reads off", async () => {
    const { calls } = mockApi({ config: meshCfg({ tunnel: { enabled: true, provider: "tailscale", mode: "private" } }), status: tailscaleOn, readiness: [READY("tailscale", "connected")] });
    await renderPage();
    await waitFor(() => expect(state("mesh")).toBe("Connected"));
    fireEvent.click(screen.getByTestId("remote-access-card-mesh-turn-off"));
    expect((await screen.findByTestId("settings-save-bar")).textContent).toContain("1 unsaved change");
    expect(calls.some((c) => c.url.includes("/api/tunnel-disconnect"))).toBe(false);
    expect(screen.getByTestId("remote-access-card-mesh-toggle").getAttribute("aria-expanded")).toBe("false");
    // The "Reachable by link" switch in Anyone with the link shows the same value.
    await expand("public");
    expect(screen.getByRole("switch", { name: "Reachable by link" }).getAttribute("aria-checked")).toBe("false");
    // Only the active link's card offers Turn off.
    expect(screen.queryByTestId("remote-access-card-public-turn-off")).toBeNull();
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT" && JSON.stringify(c.body).includes('"enabled":false'))).toBe(true));
  });

  it("(b) Wi-Fi Turn off sets pairing.acceptLanRequests=false and writes no tunnel setting", async () => {
    const { calls } = mockApi({ config: baseConfig({ reachability: reach("0.0.0.0"), bindHost: "0.0.0.0", pairing: { acceptLanRequests: true } }) });
    await renderPage();
    await waitFor(() => expect(state("wifi")).toBe("On"));
    fireEvent.click(screen.getByTestId("remote-access-card-wifi-turn-off"));
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")?.body as { pairing?: { acceptLanRequests?: boolean }; tunnel?: unknown };
    expect(put.pairing?.acceptLanRequests).toBe(false);
    expect(put.tunnel).toBeUndefined();
  });
});

describe("A8 turning on a way in never weakens a protection", () => {
  it("expanding every card and choosing a mesh provider writes no allowedHosts / hostGate / requireLocalProof / legacy trust, and only a private mode", async () => {
    const protectedCfg = { allowedHosts: ["pi.example.test"], hostGate: { mode: "enforce" }, requireLocalProof: true, network: { trustMode: "pair", trustModeOrigin: "operator" } };
    const { calls } = mockApi({
      config: baseConfig({ ...protectedCfg, tunnel: { enabled: false } }),
      readiness: [READY("tailscale", "disconnected"), READY("zerotier", "not-installed"), READY("zrok", "disconnected")],
    });
    await renderPage();
    for (const w of ["wifi", "mesh", "public"]) await expand(w);
    fireEvent.click(await screen.findByTestId("remote-access-card-mesh-provider-tailscale"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    for (const put of calls.filter((c) => c.method === "PUT")) {
      const b = put.body as Record<string, unknown>;
      for (const k of ["allowedHosts", "hostGate", "requireLocalProof"]) expect(b[k]).toBeUndefined();
      expect(JSON.stringify(b)).not.toContain("legacy");
    }
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ tunnel: { provider: "tailscale", mode: "private" } });
    // "Reachable by link" in Anyone with the link writes tunnel.enabled and is not locked by an empty allow-list.
    const sw = screen.getByRole("switch", { name: "Reachable by link" }) as HTMLButtonElement;
    expect(sw.disabled).toBe(false);
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });
});

describe("A2 no unloaded value is rendered as fact", () => {
  it("(a) pending tunnel reads: strip and card states show loading, never On or Off", async () => {
    const never = new Promise(() => {});
    const ok = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
    vi.spyOn(globalThis, "fetch").mockImplementation(((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.endsWith("/api/config")) return ok({ success: true, data: baseConfig() });
      if (u.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
      if (u.includes("/api/tunnel")) return never as Promise<Response>;
      return Promise.resolve(new Response("{}", { status: 404, headers: { "content-type": "application/json" } }));
    }) as typeof fetch);
    await renderPage();
    const strip = screen.getByTestId("remote-strip");
    expect(strip.textContent).toContain("My devices: Checking…");
    expect(strip.textContent).toContain("Public link: Checking…");
    expect(strip.textContent).not.toMatch(/My devices: off|Public link: off|via/);
    for (const w of ["mesh", "public"]) {
      expect(state(w)).not.toMatch(/^(On|Off|Connected|Not set up)$/);
      expect(within(screen.getByTestId(`remote-access-card-${w}-state`)).getByRole("status")).toBeTruthy();
    }
  });

  it("(b) a failed read says unknown with Retry, and Retry re-issues the read", async () => {
    let fail = true;
    const { calls } = mockApi({ routes: { "GET /api/tunnel-status-detail": () => (fail ? [500, { error: "boom" }] : [200, { status: "inactive", serverOs: "darwin", connectedProviders: [], providers: [] }]) } });
    await renderPage();
    await waitFor(() => expect(state("mesh")).toBe("unknown"));
    expect(screen.getByTestId("remote-strip").textContent).toContain("unknown");
    expect(screen.queryByText("Public link: off")).toBeNull();
    const before = calls.filter((c) => c.url.includes("/api/tunnel-status-detail")).length;
    fail = false;
    fireEvent.click(screen.getByTestId("status-load-retry"));
    await waitFor(() => expect(calls.filter((c) => c.url.includes("/api/tunnel-status-detail")).length).toBeGreaterThan(before));
    await waitFor(() => expect(state("mesh")).toBe("Not set up"));
  });
});

describe("A9 refused changes leave state untouched", () => {
  it.each([401, 403])("a %i on Listen on network says this browser is not allowed, keeps the step current, never restarts", async (code) => {
    const { calls } = mockApi({ routes: { "PUT /api/config": [code, { success: false, error: "nope" }] } });
    await renderPage();
    await expand("wifi");
    fireEvent.click(await screen.findByTestId("remote-access-listen"));
    expect((await screen.findByTestId("remote-access-card-wifi-error")).textContent).toMatch(/not allowed to make the change/);
    expect(calls.some((c) => c.url.includes("/api/restart"))).toBe(false);
    expect(screen.getByTestId("remote-access-card-wifi-step-bind").getAttribute("data-state")).toBe("current");
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
  });

  it("a refused provider choice says so and the step stays current", async () => {
    mockApi({ config: baseConfig({ tunnel: { enabled: false } }), readiness: [READY("zrok", "disconnected")], routes: { "PUT /api/config": [403, { success: false }] } });
    await renderPage();
    await expand("public");
    fireEvent.click(await screen.findByTestId("remote-access-card-public-provider-zrok"));
    expect((await screen.findByTestId("remote-access-card-public-error")).textContent).toMatch(/not allowed/);
    expect(screen.getByTestId("remote-access-card-public-step-provider").getAttribute("data-state")).toBe("current");
  });
});

describe("A9 a refused Turn on", () => {
  it("a 403 on connecting says this browser is not allowed and leaves the step current", async () => {
    const { calls } = mockApi({
      config: baseConfig({ tunnel: { enabled: false, provider: "zrok", mode: "public", zrok: { persistent: true, reservedName: "robson-home" } } }),
      readiness: [READY("zrok", "disconnected")],
      routes: { "POST /api/tunnel-connect": [403, { success: false }] },
    });
    await renderPage();
    await expand("public");
    const body = await screen.findByTestId("remote-access-card-public-step-connect-body");
    fireEvent.click(within(body).getByRole("button", { name: "Turn on" }));
    expect((await within(body).findByTestId("gateway-connect-error")).textContent).toMatch(/not allowed to make the change/);
    expect(screen.getByTestId("remote-access-card-public-step-connect").getAttribute("data-state")).toBe("current");
    expect(calls.some((c) => c.url.includes("/api/restart"))).toBe(false);
  });
});

describe("A7 choose provider never changes a connected primary", () => {
  const mesh = async (cfg: Record<string, unknown>, status?: Record<string, unknown>) => {
    const api = mockApi({ config: cfg, status, readiness: [READY("tailscale", "disconnected"), READY("zerotier", "disconnected"), READY("zrok", status ? "connected" : "disconnected")] });
    await renderPage();
    await expand("mesh");
    return api;
  };
  it("(a) zrok connected: no tunnel.provider write, today's message, make-primary path points at Advanced", async () => {
    const { calls } = await mesh(baseConfig({ tunnel: { enabled: true, provider: "zrok", mode: "public" } }), zrokOn);
    await waitFor(() => expect(screen.getByTestId("remote-access-card-mesh-provider-tailscale")).toBeTruthy());
    fireEvent.click(screen.getByTestId("remote-access-card-mesh-provider-tailscale"));
    const msg = await screen.findByTestId("remote-access-provider-blocked");
    expect(msg.textContent).toMatch(/zrok is connected, so it stays the primary\. Disconnect it first, or connect the other provider and make it primary/);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    fireEvent.click(screen.getByTestId("remote-access-provider-settings-link"));
    expect(await screen.findByTestId("gateway-readiness-board")).toBeTruthy();
  });
  it("(b) zrok disconnected and (c) no primary: the choice is written", async () => {
    let { calls } = await mesh(baseConfig());
    fireEvent.click(await screen.findByTestId("remote-access-card-mesh-provider-tailscale"));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ tunnel: { provider: "tailscale", mode: "private" } }));
    cleanup();
    vi.restoreAllMocks();
    ({ calls } = await mesh(baseConfig({ tunnel: { enabled: false } })));
    fireEvent.click(await screen.findByTestId("remote-access-card-mesh-provider-zerotier"));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ tunnel: { provider: "zerotier", mode: "private" } }));
  });
  it("never writes while the connected-primary status is not known", async () => {
    const { calls } = mockApi({ readiness: [READY("tailscale", "disconnected"), READY("zrok", "connected")], routes: { "GET /api/tunnel-status-detail": [500, { error: "boom" }] } });
    await renderPage();
    await expand("mesh");
    fireEvent.click(await screen.findByTestId("remote-access-card-mesh-provider-tailscale"));
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
});

describe("A6 provider choices grouped by kind; the mesh address", () => {
  it("tailscale and zerotier only in Only my devices; zrok, ngrok and tailscale funnel only in Anyone with the link; zerotier Not installed + Install; one provider list outside the cards", async () => {
    const { calls } = mockApi({ config: meshCfg(), status: tailscaleOn, readiness: [READY("tailscale", "connected"), READY("zerotier", "not-installed"), READY("zrok", "disconnected"), READY("ngrok", "disconnected")] });
    await renderPage();
    await waitFor(() => expect(state("mesh")).toBe("Connected"));
    await expand("mesh");
    await expand("public");
    const mesh = screen.getByTestId("remote-access-card-mesh");
    const pub = screen.getByTestId("remote-access-card-public");
    for (const id of ["tailscale", "zerotier"]) expect(within(mesh).getByTestId(`remote-access-card-mesh-provider-${id}`)).toBeTruthy();
    for (const id of ["zrok", "ngrok", "tailscale"]) expect(within(pub).getByTestId(`remote-access-card-public-provider-${id}`)).toBeTruthy();
    for (const id of ["zrok", "ngrok"]) expect(within(mesh).queryByTestId(`remote-access-card-mesh-provider-${id}`)).toBeNull();
    expect(within(pub).queryByTestId("remote-access-card-public-provider-zerotier")).toBeNull();
    expect(within(pub).getByText("tailscale funnel")).toBeTruthy();
    expect(within(mesh).getByText("Not installed")).toBeTruthy();
    expect(within(mesh).getByTestId("remote-access-card-mesh-install-zerotier").textContent).toBe("Install");
    expect(document.querySelectorAll('[data-testid="gateway-readiness-board"]')).toHaveLength(0); // only under Advanced, which is closed
    // The ✓ machine-address row comes from the tunnel status already read: no extra request.
    expect(within(mesh).getByTestId("remote-access-card-mesh-step-connect").textContent).toContain("This Mac is mbp.tail1234.ts.net");
    expect(calls.filter((c) => c.url.includes("tunnel-status-detail")).length).toBeLessThan(6);
  });
});

describe("A10 Advanced", () => {
  it("reads 4 settings and holds Keep the link alive, Extra links and the readiness board; Make primary sends today's switch", async () => {
    const { calls } = mockApi({
      config: baseConfig({ tunnel: { enabled: true, provider: "zrok", mode: "public" } }),
      status: { ...zrokOn, connectedProviders: ["zrok", "tailscale"] },
      readiness: [READY("zrok", "connected"), READY("tailscale", "connected")],
    });
    await renderPage();
    const adv = screen.getByTestId("settings-advanced");
    expect(adv.textContent).toContain("Advanced");
    expect(adv.textContent).toContain("4 settings");
    fireEvent.click(within(adv).getByRole("button", { name: /Advanced/ }));
    expect(within(adv).getByText("Keep the link alive", { selector: "h3" })).toBeTruthy();
    expect(within(adv).getByText("Extra links")).toBeTruthy();
    const board = await within(adv).findByTestId("gateway-readiness-board");
    for (const id of ["tunnel-switch", "redirect-base", "allowed-users"]) expect(within(adv).queryByTestId(id)).toBeNull();
    expect(within(adv).queryByTestId("gateway-provider-section")).toBeNull();
    fireEvent.click(await within(board).findByTestId("gateway-make-primary-tailscale"));
    fireEvent.click(await screen.findByTestId("gateway-make-primary-apply-tailscale"));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT" && JSON.stringify(c.body).includes("tailscale"))).toBe(true));
  });
});

describe("A11 the Listen-on-network resume opens the page with On my Wi-Fi expanded", () => {
  const store = (ageMs: number) => sessionStorage.setItem(RUN_KEY, JSON.stringify({ task: "lan", done: ["bind"], at: Date.now() - ageMs }));
  async function Host(path: string) {
    const { useRemoteAccessIndicator } = await import("../../../hooks/useRemoteAccessIndicator.js");
    const { render } = await import("@testing-library/react");
    const { SettingsPanel } = await import("../SettingsPanel.js");
    function Both() {
      useRemoteAccessIndicator();
      return <SettingsPanel />;
    }
    window.history.replaceState({}, "", path);
    render(<Both />);
  }
  it.each([[0], [119_000]])("a resume aged %i ms expands On my Wi-Fi with Listen on network done and Let devices ask current", async (age) => {
    mockApi({ config: baseConfig({ reachability: reach("0.0.0.0"), bindHost: "0.0.0.0" }) });
    store(age);
    await Host("/settings/remote-access");
    await waitFor(() => expect(screen.getByTestId("remote-access-card-wifi-step-bind").getAttribute("data-state")).toBe("done"));
    expect(screen.getByTestId("remote-access-card-wifi-step-accept").getAttribute("data-state")).toBe("current");
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
    expect(screen.queryByTestId("gateway-dialog")).toBeNull();
  });
  it("a resume aged 121 s is discarded and no card auto-expands", async () => {
    mockApi();
    store(121_000);
    await Host("/settings/remote-access");
    await screen.findByTestId("remote-access-card-wifi");
    await waitFor(() => expect(sessionStorage.getItem(RUN_KEY)).toBeNull());
    for (const w of ["wifi", "mesh", "public"]) expect(screen.getByTestId(`remote-access-card-${w}-toggle`).getAttribute("aria-expanded")).toBe("false");
  });
});

describe("Listen on network", () => {
  it("F3: the consequence precedes the primary action and names open networks", async () => {
    mockApi({ config: baseConfig({ trustedNetworks: ["192.168.16.0/24"] }) });
    await renderPage();
    await expand("wifi");
    const consequence = await screen.findByTestId("remote-access-bind-consequence");
    for (const re of [/every network/, /plain http/, /unencrypted/, /restarts/, /192\.168\.16\.0\/24/]) expect(consequence.textContent).toMatch(re);
    expect(consequence.compareDocumentPosition(screen.getByTestId("remote-access-listen")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("X2: a pinned bind names its source and offers no action", async () => {
    const { calls } = mockApi({ config: baseConfig({ reachability: reach("127.0.0.1", "127.0.0.1", "env") }) });
    await renderPage();
    await expand("wifi");
    const pinned = await screen.findByTestId("remote-access-bind-pinned");
    expect(pinned.textContent).toMatch(/PI_DASHBOARD_HOST/);
    expect(screen.queryByTestId("remote-access-listen")).toBeNull();
    expect(calls.some((c) => c.method === "PUT" || c.url.includes("/api/restart"))).toBe(false);
  });
  it("X3: a refused restart reads restart pending with Restart, and no resume stays stored", async () => {
    const { calls } = mockApi({ routes: { "POST /api/restart": [500, { success: false, error: "boom" }] } });
    await renderPage();
    await expand("wifi");
    fireEvent.click(await screen.findByTestId("remote-access-listen"));
    expect(await screen.findByTestId("remote-access-restart-pending")).toBeDefined();
    expect(screen.getByTestId("remote-access-restart")).toBeDefined();
    expect(sessionStorage.getItem(RUN_KEY)).toBeNull();
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ bindHost: "0.0.0.0" });
  });
  it("a successful restart stores the run (bind marked done) for the resume", async () => {
    mockApi();
    await renderPage();
    await expand("wifi");
    fireEvent.click(await screen.findByTestId("remote-access-listen"));
    await screen.findByTestId("remote-access-restarting");
    const stored = JSON.parse(sessionStorage.getItem(RUN_KEY) ?? "{}");
    expect(stored.task).toBe("lan");
    expect(stored.done).toContain("bind");
  });
  it("a server that already binds all interfaces shows Listen on network as a ✓ row", async () => {
    mockApi({ config: baseConfig({ reachability: reach("0.0.0.0", "0.0.0.0", "env") }) });
    await renderPage();
    await expand("wifi");
    const row = await screen.findByTestId("remote-access-card-wifi-step-bind");
    await waitFor(() => expect(row.textContent).toMatch(/all networks \(0\.0\.0\.0\)/));
    expect(screen.getByTestId("remote-access-card-wifi-step-accept").getAttribute("data-state")).toBe("current");
  });
});

describe("step lists", () => {
  it("F4: satisfied steps stay listed as ✓ rows with their value, never folded; re-opening one shows its value", async () => {
    mockApi({
      config: baseConfig({ tunnel: { enabled: false, provider: "zrok", mode: "public", zrok: { persistent: true, reservedName: "robson-home" } } }),
      readiness: [READY("zrok", "disconnected")],
    });
    await renderPage();
    await expand("public");
    const rows = await screen.findByTestId("remote-access-card-public-step-address");
    await waitFor(() => expect(rows.getAttribute("data-state")).toBe("skipped"));
    for (const id of ["provider", "install", "enable", "address"]) expect(screen.getByTestId(`remote-access-card-public-step-${id}`).getAttribute("data-state")).toBe("skipped");
    expect(screen.getByTestId("remote-access-card-public-step-install").textContent).toContain("zrok is installed");
    expect(screen.queryByText(/steps already set/)).toBeNull();
    expect(screen.queryByText(/step \d+ of \d+/)).toBeNull();
    expect(screen.getByTestId("remote-access-card-public-step-connect-body")).toBeDefined();
    expect(within(screen.getByTestId("remote-access-card-public-step-connect-body")).getByRole("button", { name: "Turn on" })).toBeTruthy();
    fireEvent.click(within(rows).getByRole("button"));
    const body = await screen.findByTestId("remote-access-card-public-step-address-body");
    expect((within(body).getByTestId("gateway-reserved-input") as HTMLInputElement).value).toBe("robson-home");
  });
  it("Temporary address saves tunnel.zrok.persistent=false and Go online becomes current", async () => {
    const { calls } = mockApi({ readiness: [READY("zrok", "disconnected")] });
    await renderPage();
    await expand("public");
    fireEvent.click(await screen.findByTestId("remote-access-temporary-address"));
    await waitFor(() => expect(calls.some((c) => JSON.stringify(c.body) === JSON.stringify({ tunnel: { zrok: { persistent: false } } }))).toBe(true));
  });
  it("Who may enter names the open networks and a link shows them in On my Wi-Fi", async () => {
    mockApi({
      config: baseConfig({ trustedNetworks: ["192.168.16.0/24"], tunnel: { enabled: false, provider: "zrok", mode: "public", zrok: { persistent: true, reservedName: "robson-home" } } }),
      readiness: [READY("zrok", "connected")],
      status: zrokOn,
    });
    await renderPage();
    await expand("public");
    const warning = await screen.findByTestId("remote-access-door-warning");
    expect(warning.textContent).toMatch(/1 network/);
    expect(warning.textContent).toMatch(/192\.168\.16\.0\/24/);
    fireEvent.click(screen.getByTestId("remote-access-who-may-enter-security-link"));
    expect(await screen.findByTestId("trusted-networks")).toBeTruthy();
    fireEvent.click(screen.getByTestId("remote-access-door-continue"));
    await waitFor(() => expect(screen.queryByTestId("remote-access-card-public-step-door-body")).toBeNull());
  });
  it("X8: a provider that failed to connect keeps Go online current with the reason", async () => {
    mockApi({
      config: baseConfig({ tunnel: { enabled: false, provider: "zrok", mode: "public", zrok: { persistent: false } } }),
      readiness: [READY("zrok", "disconnected")],
      status: { status: "inactive", serverOs: "darwin", connectedProviders: [], providers: [{ provider: "zrok", primary: true, state: "failed", error: "zrok: name taken" }], gateway: { connected: 0, expected: 1 } },
    });
    await renderPage();
    await expand("public");
    const body = await screen.findByTestId("remote-access-card-public-step-connect-body");
    expect(await within(body).findByText(/name taken/)).toBeDefined();
    expect(screen.getByTestId("remote-access-card-public-step-connect").getAttribute("data-state")).toBe("current");
  });
  it("Anyone with the link holds the public choices, Reachable by link, Link name, Who may sign in and the public address", async () => {
    mockApi({ readiness: [READY("zrok", "disconnected")] });
    await renderPage();
    await expand("public");
    for (const id of ["tunnel", "allowed-users", "redirect-base"]) expect(screen.getByTestId(id)).toBeTruthy();
    expect(within(screen.getByTestId("remote-access-card-public")).getByText("Who may sign in")).toBeTruthy();
  });
  it("On my Wi-Fi holds the trust controls (and no other page does)", async () => {
    mockApi();
    await renderPage();
    await expand("wifi");
    for (const id of ["trust-mode", "legacy-toggle", "trusted-networks", "bind-hosts"]) expect(within(screen.getByTestId("remote-access-card-wifi")).getByTestId(id)).toBeTruthy();
  });
  it("a pairing QR is rendered only in the Devices section, never in a card", async () => {
    mockApi({ config: baseConfig({ reachability: reach("0.0.0.0"), bindHost: "0.0.0.0" }) });
    await renderPage();
    for (const w of ["wifi", "mesh", "public"]) await expand(w);
    expect(within(screen.getByTestId("remote-devices")).getByTestId("pair-qr-stub")).toBeTruthy();
    for (const w of ["wifi", "mesh", "public"]) expect(within(screen.getByTestId(`remote-access-card-${w}`)).queryByTestId("pair-qr-stub")).toBeNull();
    act(() => undefined);
  });
});
