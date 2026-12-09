/**
 * Security & access › Overview over the real `SettingsPanel`: trust presets, posture, Advanced.
 * Test names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (task 13.2; 19.100, 19.102, 19.103).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }),
}));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));

const baseConfig = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  bindHost: "127.0.0.1", tunnel: { enabled: false }, devBuildOnReload: false,
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
type Call = { url: string; method?: string; body?: any };
let calls: Call[];
let config: Record<string, unknown>;
const ok = (data: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(data) });
const puts = () => calls.filter((c) => c.url === "/api/config" && c.method === "PUT");

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  calls = [];
  config = { ...baseConfig };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
    if (url === "/api/config" && !init?.method) return ok({ success: true, data: config });
    if (url === "/api/config" && init?.method === "PUT") return ok({ success: true });
    if (url.includes("/api/health")) return ok({ ok: true, startedAt: "2025-01-01T00:00:00Z" });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function open() {
  window.history.replaceState({}, "", "/settings/security-overview");
  render(<SettingsPanel />);
  await screen.findByTestId("who-can-reach");
}

describe("19.100 AE100 trust presets preview and write together on Save", () => {
  it("previews, discards, then saves bindHost + pair + tunnel + host check state together", async () => {
    await open();
    expect(within(screen.getByTestId("preset-local")).getByText("In use")).toBeTruthy();
    fireEvent.click(screen.getByTestId("preset-phone"));
    const preview = screen.getByTestId("preset-preview");
    expect(preview.textContent).toContain("Listens on");
    expect(preview.textContent).toContain("this computer only");
    expect(preview.textContent).toContain("all network cards");
    expect(preview.textContent).toContain("Devices");
    expect(preview.textContent).toContain("pair each one");
    expect(preview.textContent).not.toMatch(/allowed host/i);
    expect(preview.textContent).not.toContain("After saving, pair your phone with a QR code.");
    fireEvent.click(within(preview).getByTestId("settings-help"));
    expect(screen.getByTestId("settings-help-tip").textContent).toContain("After saving, pair your phone with a QR code.");
    expect(puts()).toHaveLength(0);
    fireEvent.click(await screen.findByTestId("discard-btn"));
    await waitFor(() => expect(screen.getByTestId("preset-local").getAttribute("aria-checked")).toBe("true"));
    expect(screen.queryByTestId("preset-preview")).toBeNull();
    fireEvent.click(screen.getByTestId("preset-phone"));
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const body = puts()[0].body;
    expect(body.bindHost).toBe("0.0.0.0");
    expect(body.network).toEqual({ trustMode: "pair" });
    expect(body.allowedHosts).toBeUndefined();
    await screen.findByText("Saved. Pair your phone to connect it.");
    expect(screen.getByRole("button", { name: "Pair your phone" })).toBeTruthy();
  });

  it("From anywhere blocks Save until sign-in is set up", async () => {
    await open();
    fireEvent.click(screen.getByTestId("preset-anywhere"));
    expect(await screen.findByText("Set up sign-in first.")).toBeTruthy();
    expect((screen.getByTestId("save-btn") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("settings-save-invalid").textContent).toContain("Set up sign-in first");
  });
});

describe("19.192 AE192 trust presets write together", () => {
  const signedIn = { auth: { secret: "", providers: { github: { clientId: "id", clientSecret: "s" } }, allowedUsers: ["dana"] } };
  it("AE192: Save sends exactly one PUT with bindHost-or-tunnel, hostGate.mode, network.trustMode, tunnel.enabled and no allowedHosts", async () => {
    config = { ...baseConfig, ...signedIn, bindHost: "0.0.0.0", hostGate: { mode: "report" } };
    await open();
    fireEvent.click(screen.getByTestId("preset-anywhere"));
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    const body = puts()[0].body;
    expect(body.tunnel).toMatchObject({ enabled: true });
    expect(body.hostGate).toEqual({ mode: "enforce" });
    expect(body.network).toMatchObject({ trustMode: "pair" });
    expect(body.allowedHosts).toBeUndefined();
  });
  it("AE192: on a 500 the Save bar shows the error and the In use pill stays on the saved preset", async () => {
    config = { ...baseConfig, ...signedIn, hostGate: { mode: "report" }, tunnel: { enabled: true } };
    (globalThis.fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation((url: string, init?: any) => {
      calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined });
      if (url === "/api/config" && init?.method === "PUT") return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ success: false, error: "boom" }) });
      if (url === "/api/config") return ok({ success: true, data: config });
      if (url.includes("/api/health")) return ok({ ok: true });
      if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
    });
    await open();
    fireEvent.click(screen.getByTestId("preset-phone"));
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(puts()).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("settings-save-bar").textContent).toMatch(/boom|fail|error/i));
    expect(within(screen.getByTestId("preset-anywhere")).getByText("In use")).toBeTruthy();
    expect(within(screen.getByTestId("preset-phone")).queryByText("In use")).toBeNull();
    expect(screen.getByTestId("preset-preview")).toBeTruthy();
    expect(screen.getByTestId("preset-phone").getAttribute("aria-checked")).toBe("true");
    const body = puts()[0].body;
    expect(body.bindHost).toBe("0.0.0.0");
    expect(body.hostGate).toEqual({ mode: "enforce" });
    expect(body.network).toMatchObject({ trustMode: "pair" });
    expect(body.tunnel).toMatchObject({ enabled: false });
    expect(body.allowedHosts).toBeUndefined();
  });
});

describe("19.194 AE194 Anywhere Save waits for sign-in", () => {
  it("AE194: From anywhere without sign-in blocks Save, offers Set up sign-in and sends no PUT", async () => {
    await open();
    fireEvent.click(screen.getByTestId("preset-anywhere"));
    expect(await screen.findByText("Set up sign-in first.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Set up sign-in" })).toBeTruthy();
    const save = screen.getByTestId("save-btn") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(puts()).toHaveLength(0);
  });
});

describe("19.102 AE102 Overview shows the effective posture", () => {
  it("lists every layer with a Change link and keeps the saved posture while a preset is only selected", async () => {
    await open();
    fireEvent.click(screen.getByTestId("preset-anywhere"));
    const pill = (id: string) => screen.getByTestId(`posture-${id}`).textContent ?? "";
    expect(pill("local-proof")).toContain("Yes");
    expect(pill("host-check")).toContain("Enforced");
    expect(pill("reachable")).toContain("This computer");
    expect(pill("devices")).toContain("Not needed");
    expect(pill("tunnel")).toContain("Off");
    expect(pill("tunnel-signin")).toContain("Not needed");
    expect(pill("folder-access")).toContain("Asking first");
    expect(pill("csp-status")).toContain("Report only");
    for (const id of ["local-proof", "host-check", "reachable", "devices", "tunnel", "tunnel-signin", "folder-access", "csp-status"]) {
      expect(within(screen.getByTestId(`posture-${id}`)).getByRole("button", { name: "Change" })).toBeTruthy();
    }
  });
});

describe("19.103 AE103 hardening knobs live under Advanced", () => {
  it("collapsed '6 settings' disclosure with read-only CSP and plain empty texts; Open Remote access navigates", async () => {
    await open();
    const adv = screen.getByTestId("settings-advanced");
    expect(adv.textContent).toContain("6 settings");
    expect(screen.queryByTestId("csp")).toBeNull();
    fireEvent.click(within(adv).getByRole("button", { name: /Advanced/ }));
    const csp = screen.getByTestId("csp");
    expect(csp.textContent).toContain("Set by environment");
    expect(within(csp).queryByRole("combobox")).toBeNull();
    expect(adv.textContent).toContain("None added. Local hosts need no entry.");
    expect(adv.textContent).toContain("None. Every request needs sign-in or pairing.");
    fireEvent.click(within(adv).getByRole("button", { name: "Open Remote access" }));
    expect(window.location.pathname).toBe("/settings/remote-access");
  });
});

describe("security hardening: paths that skip sign-in", () => {
  it("rejects a path that would skip sign-in for every request or has no leading slash", async () => {
    await open();
    fireEvent.click(within(screen.getByTestId("settings-advanced")).getByRole("button", { name: /Advanced/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add path" }));
    const input = screen.getByRole("textbox", { name: "Paths that skip sign-in" });
    for (const bad of ["/", "/*", "webhooks"]) {
      fireEvent.change(input, { target: { value: bad } });
      fireEvent.click(screen.getByRole("button", { name: "Add" }));
      expect(screen.getByRole("alert")).toBeTruthy();
    }
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
    fireEvent.change(input, { target: { value: "/webhooks/github" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await screen.findByTestId("settings-save-bar")).toBeTruthy();
  });
});
