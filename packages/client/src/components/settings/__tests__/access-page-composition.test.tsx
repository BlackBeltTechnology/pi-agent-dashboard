/**
 * Access-page composition (change: add-access-grants-and-review, tasks
 * 7.1 / 7.4 / 7.5 / 7.6 / 7.7 / 7.9 / 7.13).
 *
 * Harness glue copied from ./settings-page-composition.test.tsx.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveClientTrustMode } from "../../../lib/network-trust/trust-posture.js";
import { AccessSection } from "../AccessSection.js";
import { SettingsPanel } from "../SettingsPanel.js";

const mockConfig = {
  port: 8000,
  piPort: 9999,
  autoStart: true,
  autoShutdown: true,
  shutdownIdleSeconds: 300,
  spawnStrategy: "headless",
  tunnel: { enabled: true, watchdog: { enabled: true, intervalMs: 30000, failureThreshold: 3, probeTimeoutMs: 5000 } },
  devBuildOnReload: false,
  dashboardName: "",
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};

/** Mutable per-test aggregate snapshot served by GET /api/access/grants. */
let accessFixture: Record<string, unknown> | null = null;

/** Mutable `/api/health` `trustPosture` (null = not disclosed to this caller). */
let postureFixture: Record<string, unknown> | null = null;

/** Every fetch, recorded for the zero-writes assertion (task 7.7). */
const fetchCalls: Array<{ url: string; method?: string; body?: Record<string, unknown> }> = [];

function jsonOk(data: unknown) {
  return { ok: true, status: 200, json: () => Promise.resolve({ success: true, data }) };
}

function mockFetch() {
  return vi.fn().mockImplementation((url: string, options?: { method?: string; body?: string }) => {
    fetchCalls.push({ url, method: options?.method, ...(options?.body ? { body: JSON.parse(options.body) } : {}) });
    const method = options?.method ?? "GET";
    if (url === "/api/access/grants" && method === "GET") {
      return Promise.resolve(jsonOk(accessFixture));
    }
    if (url === "/api/access/grants" && method === "DELETE") {
      const body = JSON.parse(options!.body!) as { subject: string; scope: string; mode?: "read" | "write" };
      const grants = accessFixture as { pathGrants: Array<{ subject: string; scope: string; mode?: "write" }> };
      // Mirrors the server: `mode` omitted removes every entry; "write"/"read" only that mode's.
      grants.pathGrants = grants.pathGrants.filter(
        (g) =>
          !(g.subject === body.subject && g.scope === body.scope &&
            (body.mode === undefined || (g.mode === "write" ? "write" : "read") === body.mode)),
      );
      return Promise.resolve(jsonOk(accessFixture));
    }
    if (url === "/api/kb/source-trust" && method === "DELETE") {
      const body = JSON.parse(options!.body!) as { hash: string };
      const grants = accessFixture as { kbTrust: Array<{ hash: string }> };
      grants.kbTrust = grants.kbTrust.filter((k) => k.hash !== body.hash);
      return Promise.resolve(jsonOk(accessFixture));
    }
    if (url === "/api/health" && method === "GET") {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ trustPosture: postureFixture }) });
    }
    if (url === "/api/config" && method === "GET") {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
    }
    if (url === "/api/config" && method === "PUT") {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    }
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  });
}

/**
 * The Folder access page was rebuilt (Stop asking, Folders pi can use, ...; see folder-access-page.test.tsx),
 * so the read-and-revoke `AccessSection` contract is pinned on the component itself.
 * See change: redesign-settings-ux-and-onboarding (task 13.4).
 */
function renderAccessSection() {
  return render(<AccessSection configTrustMode={resolveClientTrustMode(mockConfig as never).mode} />);
}

function setPath(path: string) {
  window.history.replaceState({}, "", path);
}

function gotoPage(name: string) {
  const rail = screen.getByTestId("settings-nav-rail");
  fireEvent.click(within(rail).getByRole("button", { name }));
}

function grantsFixture() {
  return {
    pathGrants: [
      { subject: "/repo/persisted", scope: "project", grantedAt: "2026-01-01T00:00:00Z", origin: "sess-a" },
      { subject: "/repo/ephemeral", scope: "session", grantedAt: "2026-01-02T00:00:00Z", origin: "sess-b" },
    ],
    worktreeTrust: [],
    kbTrust: [{ hash: "c0ffee00" }],
    projectTrust: [],
    trustedNetworks: ["192.168.1.0/24"],
    bypassHosts: ["nas.local"],
    corsOrigins: [],
    pinnedDirectories: [],
  };
}

describe("settings access page", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    fetchCalls.length = 0;
    postureFixture = null;
    setPath("/settings/general");
    global.fetch = mockFetch();
  });

  afterEach(() => cleanup());

  // 7.1 — the tab is in the nav rail and routes to its page id.
  it("adds Folder access to the nav and routes /settings/folder-access", async () => {
    render(<SettingsPanel />);
    await waitFor(() => screen.getByTestId("appearance-theme-section"));

    gotoPage("Folder access");
    await waitFor(() => expect(window.location.pathname).toBe("/settings/folder-access"));
    const section = await waitFor(() => screen.getByTestId("grants"));
    expect(section).toBeTruthy();
  });

  // 7.4 — empty snapshot renders the empty state, not an error.
  it("renders the empty state when no store holds a grant", async () => {
    accessFixture = {
      pathGrants: [], worktreeTrust: [], kbTrust: [], projectTrust: [],
      trustedNetworks: [], bypassHosts: [], corsOrigins: [], pinnedDirectories: [],
    };
    setPath("/settings/access");
    renderAccessSection();

    const empty = await waitFor(() => screen.getByTestId("access-empty-state"));
    expect(within(empty).getByText("No access grants")).toBeTruthy();
    expect(screen.queryByTestId("access-error")).toBeNull();
    // And no entry rows at all.
    expect(screen.queryByTestId("access-entry")).toBeNull();
  });

  // 7.7 — opening the page performs ZERO store writes: every request is a GET.
  it("performs no store writes while loading and rendering the page", async () => {
    accessFixture = grantsFixture();
    setPath("/settings/access");
    renderAccessSection();

    await waitFor(() => screen.getByTestId("access-section"));
    await waitFor(() => expect(screen.getAllByTestId("access-entry").length).toBeGreaterThan(0));

    const writes = fetchCalls.filter((c) => c.method && c.method !== "GET");
    expect(writes, `render issued writes: ${JSON.stringify(writes)}`).toEqual([]);
  });

  // 7.9 — THE security-relevant one: no control on the page can create a
  // grant for an arbitrary subject (design D12). The only buttons are revokes.
  it("offers no grant-creation control — revoke buttons only", async () => {
    accessFixture = grantsFixture();
    setPath("/settings/access");
    renderAccessSection();
    await waitFor(() => screen.getByTestId("access-section"));
    await waitFor(() => expect(screen.getAllByTestId("access-entry").length).toBeGreaterThan(0));

    const section = screen.getByTestId("access-section");
    const buttons = within(section).getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.getAttribute("data-testid"), "non-revoke button found").toBe("access-revoke");
    }
    // No free-form input, picker, or combobox that could name a subject.
    expect(within(section).queryAllByRole("textbox")).toEqual([]);
    expect(within(section).queryAllByRole("combobox")).toEqual([]);
    // And the page says so.
    expect(screen.getByTestId("access-review-only").textContent).toMatch(/never here/);
  });

  // 7.5 (UI half) + 7.13 — session grant renders all four fields and revokes
  // against the path-grant store; the row disappears without a restart.
  it("lists a session-scoped grant with all four fields and revokes it", async () => {
    accessFixture = grantsFixture();
    setPath("/settings/access");
    renderAccessSection();
    await waitFor(() => screen.getByTestId("access-section"));

    const rows = await waitFor(() => screen.getAllByTestId("access-entry"));
    const sessionRow = rows.find((r) => r.getAttribute("data-store") === "pathGrants" &&
      r.textContent?.includes("/repo/ephemeral"));
    expect(sessionRow).toBeDefined();
    expect(sessionRow!.textContent).toContain("Session (server process)");
    expect(sessionRow!.textContent).toContain("2026-01-02T00:00:00Z");
    expect(sessionRow!.textContent).toContain("sess-b");

    fireEvent.click(within(sessionRow!).getByTestId("access-revoke"));
    await waitFor(() =>
      expect(
        screen.getAllByTestId("access-entry").some((r) => r.textContent?.includes("/repo/ephemeral")),
      ).toBe(false),
    );
    expect(screen.queryByTestId("access-revoke-error")).toBeNull();
    // The delete went to the path-grant store's own route.
    const revoke = fetchCalls.find((c) => c.method === "DELETE" && c.url === "/api/access/grants");
    expect(revoke).toBeDefined();
  });

  // fix-file-link-editor-routing S39 — write grants carry a "Write" badge and are revoked on their own.
  it("shows a Write badge on write rows only and revokes the write row without touching the read row", async () => {
    accessFixture = {
      ...grantsFixture(),
      pathGrants: [
        { subject: "/repo/D", scope: "project", grantedAt: "2026-01-01T00:00:00Z", origin: "sess-a" },
        { subject: "/repo/D", scope: "project", grantedAt: "2026-01-02T00:00:00Z", origin: "sess-a", mode: "write" },
        { subject: "/repo/E", scope: "project", grantedAt: "2026-01-03T00:00:00Z", origin: "sess-a", mode: "write" },
      ],
    };
    setPath("/settings/access");
    renderAccessSection();
    await waitFor(() => screen.getByTestId("access-section"));

    const pathRows = () =>
      screen.getAllByTestId("access-entry").filter((r) => r.getAttribute("data-store") === "pathGrants");
    await waitFor(() => expect(pathRows()).toHaveLength(3));
    const dRows = pathRows().filter((r) => r.textContent?.includes("/repo/D"));
    expect(dRows).toHaveLength(2);
    const writeD = dRows.find((r) => within(r).queryByTestId("access-entry-mode-write"))!;
    const readD = dRows.find((r) => !within(r).queryByTestId("access-entry-mode-write"))!;
    expect(writeD).toBeDefined();
    expect(readD).toBeDefined();
    expect(within(writeD).getByTestId("access-entry-mode-write").textContent).toBe("Write");
    // Write-only E carries the badge too.
    expect(pathRows().filter((r) => within(r).queryByTestId("access-entry-mode-write"))).toHaveLength(2);

    fireEvent.click(within(writeD).getByTestId("access-revoke"));
    await waitFor(() => expect(pathRows()).toHaveLength(2));
    const revoke = fetchCalls.find((c) => c.method === "DELETE" && c.url === "/api/access/grants");
    expect(revoke?.body).toEqual({ subject: "/repo/D", scope: "project", mode: "write" });
    // The read D row remains listed, still without a badge.
    const remainingD = pathRows().filter((r) => r.textContent?.includes("/repo/D"));
    expect(remainingD).toHaveLength(1);
    expect(within(remainingD[0]).queryByTestId("access-entry-mode-write")).toBeNull();
  });

  // 7.6 — legacy hash-only KB entry renders as an opaque hash with a working
  // revoke, and never errors.
  it("renders a legacy hash-only KB entry as an opaque hash with a working revoke", async () => {
    accessFixture = grantsFixture();
    setPath("/settings/access");
    renderAccessSection();
    await waitFor(() => screen.getByTestId("access-section"));

    const row = await waitFor(() => {
      const rows = screen.getAllByTestId("access-entry");
      const found = rows.find((r) => r.getAttribute("data-store") === "kbTrust");
      expect(found, "kbTrust row missing").toBeDefined();
      return found!;
    });
    expect(row.textContent).toContain("c0ffee00");
    expect(row.querySelector('[data-testid="access-legacy-hash"]')).not.toBeNull();

    fireEvent.click(within(row).getByTestId("access-revoke"));
    await waitFor(() =>
      expect(
        screen.getAllByTestId("access-entry").some((r) => r.getAttribute("data-store") === "kbTrust"),
      ).toBe(false),
    );
    expect(screen.queryByTestId("access-error")).toBeNull();
    expect(screen.queryByTestId("access-revoke-error")).toBeNull();
    const revoke = fetchCalls.find((c) => c.method === "DELETE" && c.url === "/api/kb/source-trust");
    expect(revoke).toBeDefined();
  });

  // 7.2 (UI half) — both host-plane stores render under their OWN store
  // labels, so a revoke targets the correct field.
  it("lists bypassHosts and trustedNetworks under distinct store headings", async () => {
    accessFixture = grantsFixture();
    setPath("/settings/access");
    renderAccessSection();
    await waitFor(() => screen.getByTestId("access-section"));

    const bypass = await waitFor(() => screen.getByTestId("access-store-bypassHosts"));
    const networks = screen.getByTestId("access-store-trustedNetworks");
    expect(bypass.textContent).toContain("nas.local");
    expect(bypass.textContent).toContain("auth.bypassHosts");
    expect(networks.textContent).toContain("192.168.1.0/24");
    expect(networks.textContent).toContain("config.trustedNetworks");
  });

  // add-access-grant-dialog 8.2 — a prompt-created grant says so, and names
  // the denied subject it was widened from. A route-created grant shows neither.
  it("marks a prompt-originated path grant and its widening", async () => {
    const fixture = grantsFixture();
    fixture.pathGrants.push({
      subject: "/repo/widened",
      scope: "project",
      grantedAt: "2026-01-03T00:00:00Z",
      origin: "sess-c",
      via: "prompt",
      widenedFrom: "/repo/widened/pkg",
    } as (typeof fixture.pathGrants)[number]);
    accessFixture = fixture;
    setPath("/settings/access");
    renderAccessSection();

    const rows = await waitFor(() => {
      const r = screen.getAllByTestId("access-entry");
      expect(r.some((x) => x.textContent?.includes("/repo/widened"))).toBe(true);
      return r;
    });
    const prompted = rows.find((r) => r.textContent?.includes("/repo/widened"))!;
    expect(within(prompted).getByTestId("access-entry-via-prompt").textContent).toMatch(/via prompt/);
    expect(within(prompted).getByTestId("access-entry-widened").textContent).toContain("/repo/widened/pkg");
    const plain = rows.find((r) => r.textContent?.includes("/repo/persisted"))!;
    expect(within(plain).queryByTestId("access-entry-via-prompt")).toBeNull();
    expect(within(plain).queryByTestId("access-entry-widened")).toBeNull();
  });

  // ask-agent-file-access-in-chat #E33 — an agent-prompt grant is labelled with its
  // session; an unknown future `via` degrades to the generic prompt origin.
  it("labels agent-prompt grants and treats an unknown via as a generic prompt origin", async () => {
    const fixture = grantsFixture();
    for (const [subject, via, origin] of [
      ["/repo/agent", "agent-prompt", "sess-agent"],
      ["/repo/future", "x", "sess-future"],
    ] as const) {
      fixture.pathGrants.push({
        subject, scope: "project", grantedAt: "2026-01-04T00:00:00Z", origin, via,
      } as (typeof fixture.pathGrants)[number]);
    }
    accessFixture = fixture;
    setPath("/settings/access");
    renderAccessSection();

    const rows = await waitFor(() => {
      const r = screen.getAllByTestId("access-entry");
      expect(r.some((x) => x.textContent?.includes("/repo/future"))).toBe(true);
      return r;
    });
    const agent = rows.find((r) => r.textContent?.includes("/repo/agent"))!;
    expect(within(agent).getByTestId("access-entry-via-agent-prompt").textContent).toBe("Agent prompt");
    expect(within(agent).getByTestId("access-entry-origin").textContent).toContain("sess-agent");
    const future = rows.find((r) => r.textContent?.includes("/repo/future"))!;
    expect(within(future).getByTestId("access-entry-via-prompt")).toBeTruthy();
    expect(within(future).queryByTestId("access-entry-via-agent-prompt")).toBeNull();
  });
});

// Network-trust surfaces on the Access page. See change: retire-trusted-networks-bypass
// (test-plan #F7).
describe("settings access page — network trust", () => {
  const posture = (mode: "pair" | "legacy", origin: "upgrade" | "operator" | null, peers: number) => ({
    trustedHasLoopback: false,
    trustMode: mode,
    trustModeOrigin: origin,
    networkOnly: { admissions: peers * 3, distinctPeers: peers, lastAt: peers ? 1 : null },
  });

  async function openAccess(p: Record<string, unknown> | null) {
    accessFixture = grantsFixture();
    postureFixture = p;
    setPath("/settings/access");
    renderAccessSection();
    await waitFor(() => screen.getByTestId("access-section"));
    await waitFor(() => expect(screen.getAllByTestId("access-entry").length).toBeGreaterThan(0));
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    fetchCalls.length = 0;
    global.fetch = mockFetch();
  });
  afterEach(() => cleanup());

  it("F7 (legacy, upgrade, 3): warning banner with a count and a link to Devices", async () => {
    await openAccess(posture("legacy", "upgrade", 3));
    const banner = await screen.findByTestId("access-network-trust-banner");
    expect(banner.getAttribute("data-severity")).toBe("warning");
    expect(banner.className).toContain("--severity-warning");
    expect(banner.textContent).toContain("3 device addresses");
    const link = within(banner).getByRole("link");
    fireEvent.click(link);
    await waitFor(() => expect(window.location.pathname).toBe("/settings/remote-access"));
  });

  it("F7 (legacy, operator, 1): info banner", async () => {
    await openAccess(posture("legacy", "operator", 1));
    const banner = await screen.findByTestId("access-network-trust-banner");
    expect(banner.getAttribute("data-severity")).toBe("info");
    expect(banner.className).toContain("--severity-info");
    expect(banner.textContent).toContain("1 device address");
  });

  it.each([
    ["pair", posture("pair", "operator", 0)],
    ["legacy with no network-only device", posture("legacy", "upgrade", 0)],
    ["posture not disclosed", null],
  ])("F7 no banner for %s", async (_n, p) => {
    await openAccess(p);
    // Let the health read settle before asserting an absence.
    await waitFor(() => expect(fetchCalls.some((c) => c.url === "/api/health")).toBe(true));
    // Flush the state updates the settled read queued (no fixed-tick wait).
    await act(async () => {});
    expect(screen.queryByTestId("access-network-trust-banner")).toBeNull();
  });

  it("F7 network store headings follow the mode (revoke stays)", async () => {
    await openAccess(posture("pair", "operator", 0));
    const bypass = await waitFor(() => {
      const el = screen.getByTestId("access-store-bypassHosts");
      expect(el.textContent).toContain("May request access");
      return el;
    });
    expect(bypass.textContent).toContain("auth.bypassHosts");
    expect(screen.getByTestId("access-store-trustedNetworks").textContent).toContain("May request access — config.trustedNetworks");
    expect(within(bypass).getByTestId("access-revoke")).toBeTruthy();
  });

  it("F7 legacy keeps the original store headings", async () => {
    await openAccess(posture("legacy", "operator", 0));
    expect(screen.getByTestId("access-store-bypassHosts").textContent).toContain("Auth bypass hosts — auth.bypassHosts");
    expect(screen.getByTestId("access-store-trustedNetworks").textContent).toContain("Trusted networks — config.trustedNetworks");
  });

  it("F7 with the banner shown the section still has revoke buttons only", async () => {
    await openAccess(posture("legacy", "upgrade", 3));
    await screen.findByTestId("access-network-trust-banner");
    const section = screen.getByTestId("access-section");
    for (const button of within(section).getAllByRole("button")) {
      expect(button.getAttribute("data-testid"), "non-revoke button found").toBe("access-revoke");
    }
    expect(within(section).queryAllByRole("textbox")).toEqual([]);
  });
});

