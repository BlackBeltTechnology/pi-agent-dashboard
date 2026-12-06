import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AllowedHostsSection } from "../AllowedHostsSection.js";
import { SettingsPanel } from "../SettingsPanel.js";

// Allowed hostnames section on Settings ▸ Security — the operator surface of
// the DNS-rebinding Host gate. Unit rows mount the section directly; the
// integration rows mount the full panel (harness glue copied from
// ../../__tests__/SettingsPanel.test.tsx).
// See change: add-host-allowlist-admission.

const { fetchAutoInitWorktreePref, setAutoInitWorktreePref } = vi.hoisted(() => ({
  fetchAutoInitWorktreePref: vi.fn(),
  setAutoInitWorktreePref: vi.fn(),
}));
vi.mock("../../../lib/git/git-api.js", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/git/git-api.js")>("../../../lib/git/git-api.js");
  return { ...actual, fetchAutoInitWorktreePref, setAutoInitWorktreePref };
});
vi.mock("../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

const GATE_DEFAULT = {
  success: true,
  mode: "report",
  envOverridden: false,
  admitted: [],
  recent: [],
};

/** Mutable per-test fixture for `GET /api/host-gate`. */
let gateFixture: Record<string, unknown> = { ...GATE_DEFAULT };
let gateStatus = 200;

const panelConfig = {
  port: 8000,
  piPort: 9999,
  autoStart: true,
  autoShutdown: true,
  shutdownIdleSeconds: 300,
  spawnStrategy: "headless",
  tunnel: { enabled: true },
  devBuildOnReload: false,
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
  hostGate: { mode: "report" },
  allowedHosts: [] as string[],
};

/** Panel harness: /api/config + /api/host-gate, everything else 404s. */
function mockPanelFetch(overrides?: Record<string, unknown>) {
  const cfg = { ...panelConfig, ...overrides };
  const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
  const fn = vi.fn().mockImplementation((url: string, options?: any) => {
    calls.push({
      url,
      method: options?.method,
      body: options?.body ? JSON.parse(options.body) : undefined,
    });
    if (url === "/api/host-gate") {
      return Promise.resolve({
        ok: gateStatus < 400,
        status: gateStatus,
        json: () => Promise.resolve(gateFixture),
      });
    }
    if (url === "/api/config" && !options?.method) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: cfg }) });
    }
    if (url === "/api/config" && options?.method === "PUT") {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  });
  (globalThis as unknown as { __panelFetchCalls: typeof calls }).__panelFetchCalls = calls;
  return fn;
}

function panelPutCalls() {
  const calls = (globalThis as unknown as { __panelFetchCalls?: Array<{ url: string; method?: string; body?: unknown }> }).__panelFetchCalls ?? [];
  return calls.filter((c) => c.method === "PUT" && c.url === "/api/config");
}

function setPath(path: string) {
  window.history.replaceState({}, "", path);
}

async function renderSecurityPanel(overrides?: Record<string, unknown>) {
  global.fetch = mockPanelFetch(overrides);
  setPath("/settings/security-overview");
  render(<SettingsPanel />);
  await waitFor(() => screen.getByTestId("who-can-reach"));
  fireEvent.click(within(screen.getByTestId("settings-advanced")).getByRole("button", { name: /Advanced/ }));
}

describe("AllowedHostsSection — unit (direct mount)", () => {
  interface SectionState {
    mode: "report" | "enforce";
    hosts: string[];
  }

  // Stateful harness: the section's value props are CONTROLLED by the draft,
  // so a change must flow through a real state update or React resets the
  // DOM value on the next render — exactly what the panel does for it.
  function renderSection(
    gate: Record<string, unknown>,
    initial: SectionState = { mode: "report", hosts: [] },
    opts?: { status?: number },
  ) {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === "/api/host-gate") {
        return Promise.resolve({ ok: (opts?.status ?? 200) < 400, status: opts?.status ?? 200, json: () => Promise.resolve(gate) });
      }
      return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
    });
    const captured: SectionState = { ...initial };
    function Harness() {
      const [state, setState] = useState<SectionState>({ ...initial });
      captured.mode = state.mode;
      captured.hosts = state.hosts;
      return (
        <AllowedHostsSection
          mode={state.mode}
          allowedHosts={state.hosts}
          onModeChange={(mode) => setState((s) => ({ ...s, mode }))}
          onAllowedHostsChange={(hosts) => setState((s) => ({ ...s, hosts }))}
          onNavigate={() => {}}
        />
      );
    }
    const view = render(<Harness />);
    return { view, state: captured };
  }

  /** Wait until the gate fetch has landed (the recent list only renders then). */
  async function untilGateLoaded(hasRecent: boolean) {
    await waitFor(() =>
      expect(hasRecent ? screen.getByTestId("host-gate-recent") : screen.getByTestId("host-gate-recent-empty")).toBeTruthy(),
    );
  }

  function extra() {
    return screen.getByTestId("host-gate-extra") as HTMLTextAreaElement;
  }

  afterEach(() => cleanup());

  // test-plan #E26 — a scheme/port/path entry is explained with the bare name.
  it("marks a scheme/port/path entry invalid and states the bare hostname", async () => {
    const { state } = renderSection({ ...GATE_DEFAULT });
    await untilGateLoaded(false);
    fireEvent.change(extra(), { target: { value: "https://dash.home.arpa:9443/" } });
    fireEvent.blur(extra());
    expect(extra().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("host-gate-extra-error").textContent).toContain("dash.home.arpa");
    // The invalid entry is not silently dropped from the draft either.
    expect(state.hosts).toEqual(["https://dash.home.arpa:9443/"]);
  });

  // test-plan #E26 — a name the gate could never admit is refused at entry.
  it("refuses a name the gate cannot admit", async () => {
    renderSection({ ...GATE_DEFAULT });
    await untilGateLoaded(false);
    fireEvent.change(extra(), { target: { value: "my_service.docker" } });
    fireEvent.blur(extra());
    expect(extra().getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("host-gate-extra-error").textContent).toMatch(/cannot be used/);
  });

  // test-plan #E26 — a valid bare hostname reaches the draft, no error.
  it("accepts a bare hostname into the draft", async () => {
    const { state } = renderSection({ ...GATE_DEFAULT });
    await untilGateLoaded(false);
    fireEvent.change(extra(), { target: { value: "dash.home.arpa" } });
    fireEvent.blur(extra());
    expect(extra().getAttribute("aria-invalid")).toBeNull();
    expect(screen.queryByTestId("host-gate-extra-error")).toBeNull();
    expect(state.hosts).toEqual(["dash.home.arpa"]);
  });

  // test-plan #F7 — the outcome pill reads each entry's own outcome.
  it("renders the outcome pill per entry, not from the mode control", async () => {
    renderSection(
      {
        ...GATE_DEFAULT,
        recent: [
          { host: "a.example", count: 1, lastSeen: 1, outcome: "would-refuse" },
          { host: "b.example", count: 2, lastSeen: 2, outcome: "refused" },
        ],
      },
      { mode: "enforce", hosts: [] },
    );
    await untilGateLoaded(true);
    const rows = screen.getAllByTestId("host-gate-recent-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("would-refuse")).toBeTruthy();
    expect(within(rows[1]).getByText("refused")).toBeTruthy();
  });

  // test-plan #F5 (draft half) — Allow appends to the draft, never writes.
  it("Allow moves a refusal into the draft allow-list without a write", async () => {
    const { state } = renderSection({
      ...GATE_DEFAULT,
      recent: [{ host: "proxy-int.corp", count: 1, lastSeen: 1, outcome: "would-refuse" }],
    });
    await untilGateLoaded(true);
    const fetchSpy = global.fetch as ReturnType<typeof vi.fn>;
    fireEvent.click(screen.getByRole("button", { name: "Allow proxy-int.corp" }));
    expect(extra().value).toContain("proxy-int.corp");
    expect(state.hosts).toEqual(["proxy-int.corp"]);
    expect(screen.queryByRole("button", { name: "Allow proxy-int.corp" })).toBeNull();
    const puts = fetchSpy.mock.calls.filter((call) => (call[1] as any)?.method === "PUT");
    expect(puts).toHaveLength(0);
  });

  // test-plan #X6 — endpoint failure degrades, never crashes.
  it("keeps mode control and textarea editable when the endpoint fails", async () => {
    renderSection({ success: false }, { mode: "report", hosts: [] }, { status: 500 });
    await waitFor(() => screen.getAllByText(/Failed to load \/api\/host-gate/));
    expect(screen.getAllByText(/Failed to load \/api\/host-gate/).length).toBeGreaterThanOrEqual(2);
    for (const name of ["Report only", "Enforce"]) {
      expect((screen.getByRole("radio", { name }) as HTMLButtonElement).disabled).toBe(false);
    }
    fireEvent.change(extra(), { target: { value: "dash.home.arpa" } });
    expect(extra().value).toBe("dash.home.arpa");
  });

  // test-plan #F10 (unit half) — every control resolves an accessible name,
  // and no state is colour-only (pills carry their text).
  it("gives every control an accessible name", async () => {
    renderSection({
      ...GATE_DEFAULT,
      recent: [{ host: "rebind.example", count: 3, lastSeen: 1, outcome: "would-refuse" }],
    });
    await untilGateLoaded(true);
    expect(screen.getByRole("radiogroup", { name: /host gate mode/i })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Report only" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Enforce" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /Additional hostnames/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Allow rebind.example" })).toBeTruthy();
    expect(screen.getByText("would-refuse")).toBeTruthy();
  });
});

describe("Host check on Security & access › Overview › Advanced", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    gateFixture = { ...GATE_DEFAULT };
    gateStatus = 200;
    setPath("/settings/security-overview");
  });

  afterEach(() => cleanup());

  // The Overview replaced the Allowed hostnames section (admitted rows, refusals) with two plain
  // Advanced rows: Host check + Extra allowed host names. See change: redesign-settings-ux-and-onboarding (13.2).
  it("shows enforce when hostGate.mode is absent from the config payload (F1)", async () => {
    await renderSecurityPanel({ hostGate: undefined });
    expect((screen.getByRole("combobox", { name: "Host check" }) as HTMLSelectElement).value).toBe("enforce");
  });

  it("Enforce is written through the panel Save, never a confirm (F2)", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    await renderSecurityPanel();
    fireEvent.change(screen.getByRole("combobox", { name: "Host check" }), { target: { value: "enforce" } });
    expect(panelPutCalls()).toHaveLength(0);
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(panelPutCalls()).toHaveLength(1));
    expect((panelPutCalls()[0].body as { hostGate: unknown }).hostGate).toEqual({ mode: "enforce" });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("PI_DASHBOARD_HOST_GATE makes the host check read-only and says so (F3)", async () => {
    await renderSecurityPanel({ hostGateEnvOverride: "enforce" });
    expect(screen.queryByRole("combobox", { name: "Host check" })).toBeNull();
    const row = screen.getByTestId("host-check-mode");
    expect(row.textContent).toContain("PI_DASHBOARD_HOST_GATE");
    expect(row.textContent).toContain("Set by environment");
  });

  it("adds an extra allowed host name to the draft and writes it whole on Save", async () => {
    await renderSecurityPanel();
    fireEvent.click(screen.getByRole("button", { name: "Add host name" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Extra allowed host names" }), { target: { value: "pi.example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(panelPutCalls()).toHaveLength(1));
    expect((panelPutCalls()[0].body as { allowedHosts: unknown }).allowedHosts).toEqual(["pi.example.test"]);
  });
});

describe("Admitted hosts and recent refusals under Overview › Advanced (ui-plan §3: Allowed hostnames → Advanced)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    gateFixture = { ...GATE_DEFAULT, recent: [{ host: "proxy-int.corp", count: 1, lastSeen: 1, outcome: "would-refuse" }] };
    gateStatus = 200;
    setPath("/settings/security-overview");
  });
  afterEach(() => cleanup());

  it("lists a refusal and Allow adds it to the draft, written whole on Save", async () => {
    await renderSecurityPanel();
    fireEvent.click(await screen.findByRole("button", { name: "Allow proxy-int.corp" }));
    fireEvent.click(await screen.findByTestId("save-btn"));
    await waitFor(() => expect(panelPutCalls()).toHaveLength(1));
    expect((panelPutCalls()[0].body as { allowedHosts: unknown }).allowedHosts).toEqual(["proxy-int.corp"]);
  });

  it("shows only the read-only parts: no second Host check control", async () => {
    await renderSecurityPanel();
    await screen.findByTestId("host-gate-recent-empty").catch(() => null);
    expect(screen.getAllByRole("combobox", { name: "Host check" })).toHaveLength(1);
    expect(screen.queryByTestId("host-gate-extra")).toBeNull();
  });
});
