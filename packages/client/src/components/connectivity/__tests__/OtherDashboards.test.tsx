/**
 * System › Other dashboards (mock 2026-12-01-settings-other-dashboards): ItemRow list with Open +
 * status pill + ⋮ Rename / Forget, "Add by address" dialog (Test before Add), and the opt-in
 * "Look for dashboards on this network" switch. Protections kept: discovery off by default, a found
 * dashboard is never added until Add, Add needs a passing Test.
 * See change: redesign-settings-ux-and-onboarding (task 14.3).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OtherDashboards } from "../OtherDashboards.js";

const { listKnownServersWithAccess, addKnownServer, removeKnownServer, discoverServers, probeKnownServer, check, checkRoute } = vi.hoisted(() => ({
  listKnownServersWithAccess: vi.fn(),
  addKnownServer: vi.fn(),
  removeKnownServer: vi.fn(),
  discoverServers: vi.fn(),
  probeKnownServer: vi.fn(),
  check: vi.fn(),
  checkRoute: vi.fn(),
}));

vi.mock("../../../lib/api/known-servers-api.js", () => ({
  listKnownServersWithAccess,
  acceptKnownServerMove: vi.fn(),
  addKnownServer,
  removeKnownServer,
  discoverServers,
  probeKnownServer,
}));
vi.mock("../../../lib/server-route-check.js", async (orig) => ({
  ...(await orig<typeof import("../../../lib/server-route-check.js")>()),
  createRouteChecker: () => ({ check }),
  checkRoute,
}));

const F = `sha256:${"A".repeat(43)}`;
const entry = (host: string, label: string) => ({
  host,
  port: 8000,
  label,
  fingerprint: F,
  addedAt: "2026-01-01T00:00:00Z",
  routes: [{ host, port: 8000, scheme: "http", source: "saved" }],
});
const STUDIO = entry("192.168.10.41", "Studio Mac");
const BUILD = entry("build.local", "Build box");

beforeEach(() => {
  listKnownServersWithAccess.mockReset().mockResolvedValue({ servers: [STUDIO, BUILD], canManage: true });
  addKnownServer.mockReset().mockResolvedValue({ updated: false });
  removeKnownServer.mockReset().mockResolvedValue(undefined);
  discoverServers.mockReset().mockResolvedValue([]);
  probeKnownServer.mockReset().mockResolvedValue(null);
  check.mockReset().mockImplementation(async (r: { host: string }) =>
    r.host === "build.local" ? { kind: "unreachable" } : { kind: "proven", fingerprint: F, latencyMs: 5, access: "ok" });
  checkRoute.mockReset().mockResolvedValue({ kind: "proven", fingerprint: F, latencyMs: 5, access: "ok" });
});
afterEach(cleanup);

const rows = () => screen.findByTestId("known");

describe("OD: Other dashboards list", () => {
  it("OD1: one row per saved dashboard with the count, address, a status pill and Open", async () => {
    render(<OtherDashboards />);
    const known = await rows();
    await waitFor(() => expect(within(known).getByText("Reachable")).toBeTruthy());
    expect(within(known).getByText("Known dashboards · 2")).toBeTruthy();
    const studio = within(known).getByRole("group", { name: "Studio Mac" });
    expect(within(studio).getByText("192.168.10.41:8000", { exact: false })).toBeTruthy();
    expect(within(studio).getByRole("button", { name: "Open" })).toBeTruthy();
    const build = within(known).getByRole("group", { name: "Build box" });
    await waitFor(() => expect(within(build).getByText("Not answering")).toBeTruthy());
    expect(within(build).getByRole("button", { name: "Check again" })).toBeTruthy();
  });

  it("OD2: Forget asks first naming the dashboard; Cancel keeps it, Forget removes it", async () => {
    render(<OtherDashboards />);
    const studio = within(await rows()).getByRole("group", { name: "Studio Mac" });
    fireEvent.click(within(studio).getByRole("button", { name: /more actions|Studio Mac/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Forget" }));
    expect(await screen.findByText("Forget Studio Mac?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(removeKnownServer).not.toHaveBeenCalled();
    expect(screen.queryByText("Forget Studio Mac?")).toBeNull();
    fireEvent.click(within(studio).getByRole("button", { name: /more actions|Studio Mac/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Forget" }));
    fireEvent.click(await screen.findByRole("button", { name: "Forget" }));
    await waitFor(() => expect(removeKnownServer).toHaveBeenCalledWith("192.168.10.41", 8000, "http"));
  });

  it("OD3: Rename re-adds the same route with the new label", async () => {
    render(<OtherDashboards />);
    const studio = within(await rows()).getByRole("group", { name: "Studio Mac" });
    fireEvent.click(within(studio).getByRole("button", { name: /more actions|Studio Mac/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const input = await screen.findByLabelText("Name");
    fireEvent.change(input, { target: { value: "Studio" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(addKnownServer).toHaveBeenCalledWith("192.168.10.41", 8000, "Studio", undefined, "http"));
  });

  it("OD4: empty list says none yet", async () => {
    listKnownServersWithAccess.mockResolvedValue({ servers: [], canManage: true });
    render(<OtherDashboards />);
    expect(await screen.findByText(/None yet\./)).toBeTruthy();
  });

  it("OD5: a read-only viewer sees the list without Add by address or Forget", async () => {
    listKnownServersWithAccess.mockResolvedValue({ servers: [STUDIO], canManage: false });
    render(<OtherDashboards />);
    await rows();
    expect(screen.queryByRole("button", { name: "Add by address" })).toBeNull();
    expect(screen.getByText(/operator credential is needed/)).toBeTruthy();
  });
});

describe("OD: per-row Details keep the route table and callouts", () => {
  it("OD14: Details opens the route table for the row", async () => {
    render(<OtherDashboards />);
    const known = await rows();
    await waitFor(() => expect(within(known).getByText("Reachable")).toBeTruthy());
    const toggle = within(known).getAllByTestId(/^details-toggle-/)[0];
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(within(known).getAllByText("192.168.10.41:8000", { exact: false }).length).toBeGreaterThan(1);
  });

  it("OD15: a route that proves another identity shows the refused callout without opening Details", async () => {
    check.mockReset().mockResolvedValue({ kind: "different-identity", fingerprint: `sha256:${"B".repeat(43)}` });
    render(<OtherDashboards />);
    const known = await rows();
    await waitFor(() => expect(within(known).getAllByText("Different identity").length).toBeGreaterThan(0));
    await waitFor(() => expect(within(known).getAllByText(/never used and no credential is sent there/).length).toBeGreaterThan(0));
  });
});

describe("OD: Add by address", () => {
  const open = async () => {
    render(<OtherDashboards />);
    await rows();
    fireEvent.click(screen.getByRole("button", { name: "Add by address" }));
    return await screen.findByRole("dialog", { name: "Add a dashboard" });
  };

  it("OD6: Add stays disabled until Test connection passes, then name + Add posts it", async () => {
    const dlg = await open();
    const add = within(dlg).getByRole("button", { name: "Add" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(within(dlg).getByLabelText("Address"), { target: { value: "192.168.10.57:8000" } });
    expect(add.disabled).toBe(true);
    fireEvent.click(within(dlg).getByRole("button", { name: "Test connection" }));
    await waitFor(() => expect(within(dlg).getByText("Reachable")).toBeTruthy());
    fireEvent.change(within(dlg).getByLabelText("Name"), { target: { value: "Mac mini" } });
    expect(add.disabled).toBe(false);
    fireEvent.click(add);
    await waitFor(() => expect(addKnownServer).toHaveBeenCalledWith("192.168.10.57", 8000, "Mac mini", F, undefined));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add a dashboard" })).toBeNull());
  });

  it("OD7: a failed test shows the no-answer notice and keeps Add disabled", async () => {
    checkRoute.mockResolvedValue({ kind: "unreachable" });
    const dlg = await open();
    fireEvent.change(within(dlg).getByLabelText("Address"), { target: { value: "192.168.10.99:8000" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Test connection" }));
    expect(await within(dlg).findByText(/Nothing answered at that address/)).toBeTruthy();
    expect((within(dlg).getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
    expect(addKnownServer).not.toHaveBeenCalled();
  });

  it("OD8: an unparseable address or an already-saved one is refused without a request", async () => {
    const dlg = await open();
    fireEvent.change(within(dlg).getByLabelText("Address"), { target: { value: "not an address!!" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Test connection" }));
    expect(await within(dlg).findByRole("alert")).toBeTruthy();
    expect(checkRoute).not.toHaveBeenCalled();
    fireEvent.change(within(dlg).getByLabelText("Address"), { target: { value: "192.168.10.41:8000" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Test connection" }));
    expect((await within(dlg).findByRole("alert")).textContent).toMatch(/already added/);
    expect(checkRoute).not.toHaveBeenCalled();
  });

  it("OD9: Cancel closes without a request", async () => {
    const dlg = await open();
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog", { name: "Add a dashboard" })).toBeNull();
    expect(addKnownServer).not.toHaveBeenCalled();
  });
});

describe("OD: Find on this network", () => {
  it("OD10: the switch is off by default and nothing is scanned until it is turned on", async () => {
    render(<OtherDashboards />);
    await rows();
    const sw = screen.getByRole("switch", { name: "Look for dashboards on this network" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(discoverServers).not.toHaveBeenCalled();
    expect(screen.queryByTestId("found")).toBeNull();
  });

  it("OD11: turning it on lists found dashboards; nothing is added until Add", async () => {
    discoverServers.mockResolvedValue([{ host: "192.168.10.12", port: 8000, name: "Home server", fingerprint: F.replace("A", "B"), isLocal: false }]);
    render(<OtherDashboards />);
    await rows();
    fireEvent.click(screen.getByRole("switch", { name: "Look for dashboards on this network" }));
    const found = await screen.findByTestId("found");
    await waitFor(() => expect(within(found).getByText("Home server")).toBeTruthy());
    expect(addKnownServer).not.toHaveBeenCalled();
    fireEvent.click(within(found).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(addKnownServer).toHaveBeenCalledWith("192.168.10.12", 8000, "Home server", F.replace("A", "B")));
  });

  it("OD12: nothing new found says so", async () => {
    render(<OtherDashboards />);
    await rows();
    fireEvent.click(screen.getByRole("switch", { name: "Look for dashboards on this network" }));
    expect(await screen.findByText("No new dashboards found.")).toBeTruthy();
  });

  it("OD13: an already-saved dashboard is not offered again", async () => {
    discoverServers.mockResolvedValue([{ host: "192.168.10.41", port: 8000, name: "Studio Mac", fingerprint: F, isLocal: false }]);
    render(<OtherDashboards />);
    await rows();
    fireEvent.click(screen.getByRole("switch", { name: "Look for dashboards on this network" }));
    expect(await screen.findByText("No new dashboards found.")).toBeTruthy();
  });
});
