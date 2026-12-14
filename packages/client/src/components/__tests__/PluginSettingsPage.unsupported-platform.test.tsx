/**
 * A plugin whose manifest `platforms` omits the host OS: the page says "Not available on <OS>" instead of the
 * Needs-setup card, never the "Failed to load" pill, and mounts no body.
 * See change: add-platform-scoped-plugin-requirements (spec: dashboard-plugin-loader › Supported platforms).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginToggle } from "../../hooks/usePluginToggle.js";
import type { PluginRow } from "../../lib/package/plugins-api.js";
import { PluginSettingsPage } from "../settings/PluginSettingsPage.js";

vi.mock("../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }),
}));

afterEach(() => cleanup());

const row = (status: Record<string, unknown> = {}): PluginRow =>
  ({
    id: "bag",
    displayName: "Bag mode",
    priority: 100,
    firstParty: true,
    hasServer: true,
    hasBridge: false,
    hasClient: true,
    claims: [{ slot: "settings-section", component: "S" }],
    requires: null,
    dependsOn: [],
    dependents: [],
    status: { id: "bag", displayName: "Bag mode", enabled: true, loaded: true, claims: 1, missingRequirements: [], ...status },
  }) as PluginRow;

const toggle = (): PluginToggle => ({
  isToggling: () => false,
  toggleErrorFor: () => undefined,
  handleToggle: vi.fn(async () => {}),
  cascadeDialog: null,
  restartRequired: false,
  restarting: false,
  restartError: null,
  handleRestart: vi.fn(async () => {}),
});

describe("PluginSettingsPage — unsupported platform", () => {
  it("shows 'Not available on Windows', no Needs-setup card, no body, no failure pill", () => {
    render(
      <PluginSettingsPage
        row={row({ loaded: false, unsupportedPlatform: true, hostPlatform: "win32", missingRequirements: ["pmset"] })}
        toggle={toggle()}
      />,
    );
    expect(screen.getByTestId("plugin-page-unsupported-notice").textContent).toContain("Not available on Windows");
    expect(screen.queryByTestId("needs-setup")).toBeNull();
    expect(screen.queryByTestId("plugin-page-body-bag")).toBeNull();
    expect(screen.queryByTestId("plugin-page-load-error-bag")).toBeNull();
    const pill = screen.queryByTestId("plugin-page-pill");
    expect(pill?.textContent ?? "").not.toContain("Failed to load");
    expect(pill?.textContent ?? "").not.toContain("Not loaded");
    expect(pill?.textContent ?? "").not.toContain("Needs setup");
  });

  it("names macOS and Linux, and falls back to the raw platform for an unknown OS", () => {
    for (const [platform, label] of [["darwin", "macOS"], ["linux", "Linux"], ["freebsd", "freebsd"]] as const) {
      const { unmount } = render(
        <PluginSettingsPage row={row({ loaded: false, unsupportedPlatform: true, hostPlatform: platform })} toggle={toggle()} />,
      );
      expect(screen.getByTestId("plugin-page-unsupported-notice").textContent).toContain(`Not available on ${label}`);
      unmount();
    }
  });

  it("a supported plugin is unchanged: body mounted, no unsupported notice", () => {
    render(<PluginSettingsPage row={row()} toggle={toggle()} />);
    expect(screen.queryByTestId("plugin-page-unsupported-notice")).toBeNull();
    expect(screen.getByTestId("plugin-page-body-bag")).toBeTruthy();
  });
});
