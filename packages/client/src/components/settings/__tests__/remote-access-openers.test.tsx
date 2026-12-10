/**
 * Every former Remote access dialog opener now opens the page: provisioning goals (`lan` / `internet` / `device`),
 * the connection-menu / chip hand-off, and a request that arrives while Settings is already open. No dialog, no
 * trust / origin / pairing write. Test-plan #A14. See change: settings-hotfix (tasks 9.9, 9.12, 9.15).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openRemoteAccess, resetOpenRequest, restoreOpenerFocus, takeOpenRequest } from "../../../lib/remote-access/open-request.js";
import { ProvisionRemoteGoals } from "../../access-grant/ProvisionRequestParts.js";
import { baseConfig, mockApi } from "../../remote-access/__tests__/harness.js";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));
vi.mock("../../Gateway/GatewayPairQR.js", () => ({ GatewayPairQR: () => <div data-testid="pair-qr-stub" /> }));
vi.mock("../../connectivity/UsersSection.js", () => ({ UsersSection: () => <div data-testid="users-stub" /> }));

beforeEach(() => {
  resetOpenRequest();
  window.localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("provisioning goals open the page", () => {
  it.each([
    ["lan", { way: "wifi" }],
    ["internet", { way: "public" }],
    ["device", { scroll: "pair-a-device" }],
  ] as const)("the %s goal navigates to /settings/remote-access with its target, opens no dialog and writes nothing", (goal, expected) => {
    const { calls } = mockApi();
    window.history.replaceState({}, "", "/");
    render(<ProvisionRemoteGoals goals={[goal]} />);
    fireEvent.click(screen.getByTestId("provision-open-remote"));
    expect(window.location.pathname).toBe("/settings/remote-access");
    expect(takeOpenRequest()).toEqual(expected);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("provision-goal-opened").textContent).toContain("Remote access opened");
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  });
  it("names the card or section to choose there", () => {
    render(<ProvisionRemoteGoals goals={["lan", "internet", "device"]} />);
    const text = screen.getByTestId("provision-goals").textContent ?? "";
    for (const name of ["On my Wi-Fi", "Anyone with the link", "Pair a device"]) expect(text).toContain(name);
  });
});

describe("a request reaches the open Remote access page", () => {
  it("lan expands On my Wi-Fi, internet Anyone with the link, device scrolls to Pair a device; closing Settings returns focus to the chip", async () => {
    mockApi({ config: baseConfig() });
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.getAttribute("data-testid") ?? "");
    };
    const chip = document.createElement("button");
    chip.setAttribute("data-testid", "connection-chip");
    document.body.appendChild(chip);
    vi.spyOn(HTMLElement.prototype, "offsetParent", "get").mockImplementation(function (this: HTMLElement) {
      return this === chip ? document.body : null;
    });
    window.history.replaceState({}, "", "/settings/remote-access");
    render(<SettingsPanel />);
    await screen.findByTestId("remote-strip");
    const nav = vi.fn();
    act(() => openRemoteAccess(nav, { way: "wifi" }, chip));
    await screen.findByTestId("remote-access-card-wifi-steps");
    act(() => openRemoteAccess(nav, { way: "public" }));
    await screen.findByTestId("remote-access-card-public-steps");
    act(() => openRemoteAccess(nav, { scroll: "pair-a-device" }));
    await waitFor(() => expect(scrolled).toContain("pair-a-device"));
    expect(screen.queryByRole("dialog")).toBeNull();
    restoreOpenerFocus();
    expect(document.activeElement).toBe(chip);
    expect(within(screen.getByTestId("remote-access-card-mesh")).queryByTestId("remote-access-card-mesh-steps")).toBeNull();
    chip.remove();
  });
});
