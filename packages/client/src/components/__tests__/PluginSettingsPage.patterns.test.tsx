/**
 * Add-on settings: ONE header on every page, and the needs-setup pattern (setup card first, fields collapsed).
 * Names carry the tasks.md id and the test-plan row. Gmail's stub and MCP's list live in their own packages.
 * See change: redesign-settings-ux-and-onboarding (task 15.1; 19.123 / AE123).
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginToggle } from "../../hooks/usePluginToggle.js";
import type { PluginRow } from "../../lib/package/plugins-api.js";
import { PluginSettingsPage } from "../settings/PluginSettingsPage.js";

vi.mock("../../hooks/usePackageOperations.js", () => ({
  usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }),
}));

afterEach(() => cleanup());

const row = (id: string, displayName: string, status: Record<string, unknown> = {}): PluginRow => ({
  id,
  displayName,
  priority: 100,
  firstParty: true,
  hasServer: true,
  hasBridge: false,
  hasClient: true,
  claims: [{ slot: "settings-section", component: "S" }],
  requires: null,
  dependsOn: [],
  dependents: [],
  status: { id, displayName, enabled: true, loaded: true, claims: 1, missingRequirements: [], ...status },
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

describe("19.123 AE123 add-on pages: needs-setup, one header", () => {
  it("not set up: 'Not set up yet' + 'Needs setup' + 'Set up Hermes', no fields; the primary action reveals what is missing", () => {
    render(<PluginSettingsPage row={row("hermes-memory", "Hermes", { missingRequirements: ["pi-hermes-memory"], requirements: { piExtensions: [{ name: "pi-hermes-memory", satisfied: false }] } })} toggle={toggle()} />);
    const card = screen.getByTestId("needs-setup");
    expect(card.textContent).toContain("Not set up yet");
    expect(card.textContent).toContain("Needs setup");
    expect(card.textContent).toContain("Needs pi-hermes-memory");
    expect(screen.getByTestId("setup-btn").textContent).toBe("Set up Hermes");
    expect(screen.getByTestId("collapsed-fields").textContent).toContain("Settings appear after setup.");
    expect(screen.queryByTestId("plugin-page-body-hermes-memory")).toBeNull();
    expect(screen.queryByTestId("plugin-page-missing-requirements")).toBeNull();
    fireEvent.click(screen.getByTestId("setup-btn"));
    expect(screen.getByTestId("plugin-page-missing-requirements")).toBeTruthy();
  });

  it("ready: 'Hermes is installed and running.' sits above the fields; an add-on with no install requirement shows none", () => {
    const { unmount } = render(<PluginSettingsPage row={row("hermes-memory", "Hermes", { requirements: { piExtensions: [{ name: "pi-hermes-memory", satisfied: true }], binaries: [], services: [], paths: [] } })} toggle={toggle()} />);
    const note = screen.getByTestId("ready-note");
    expect(note.textContent).toContain("Hermes is installed and running.");
    const body = screen.getByTestId("plugin-page-body-hermes-memory");
    expect(note.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("needs-setup")).toBeNull();
    unmount();
    render(<PluginSettingsPage row={row("quota", "Provider quota")} toggle={toggle()} />);
    expect(screen.queryByTestId("ready-note")).toBeNull();
  });

  it("set up: no setup card, the plugin body is mounted", () => {
    render(<PluginSettingsPage row={row("hermes-memory", "Hermes")} toggle={toggle()} />);
    expect(screen.queryByTestId("needs-setup")).toBeNull();
    expect(screen.getByTestId("plugin-page-body-hermes-memory")).toBeTruthy();
  });

  it("one header: 'Provider quota on' switch, no plugin id or 'Enabled' in the page, id only in Details", () => {
    const { container } = render(<PluginSettingsPage row={row("quota", "Provider quota")} toggle={toggle()} />);
    const header = screen.getByTestId("settings-page-header");
    expect(within(header).getByRole("switch", { name: "Provider quota on" })).toBeTruthy();
    expect(container.textContent).not.toContain("Enabled");
    expect(screen.queryByTestId("plugin-page-id")).toBeNull();
    expect(screen.getByTestId("plugin-page-body-quota").textContent).not.toContain("Provider quota");
    fireEvent.click(screen.getByRole("button", { name: /^Details/ }));
    expect(screen.getByTestId("plugin-page-id").textContent).toBe("quota");
  });
});
