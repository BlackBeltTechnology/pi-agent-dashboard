/**
 * Scenario 19.125 (AE125): Skill Atlas on Library › Skills comes from the plugin's own settings
 * section, placed by its manifest (`placement: embed` on `library`); core names no plugin.
 * See changes: redesign-settings-ux-and-onboarding, settings-plugin-page-placement-seam.
 */
import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../resource/ScopedResourceGrid.js", () => ({ ScopedResourceGrid: () => <div data-testid="grid" /> }));
// The plugin body is the plugin's business: stub the slot so the test sees only the host placement.
vi.mock("@blackbelt-technology/dashboard-plugin-runtime/host", () => ({
  PluginSettingsPageProvider: ({ children }: { children: unknown }) => children,
  SettingsSectionByPluginSlot: ({ pluginId }: { pluginId: string }) => <div data-testid={`slot-${pluginId}`} />,
}));

import { RESERVED_SETTINGS_LABELS, resolveSettingsPlacements } from "../../../../lib/settings-promotions.js";
import { LibraryPage } from "../LibraryPage.js";
import { renderSettingsPage } from "./page-harness.js";

afterEach(cleanup);
const base = { piResources: { data: null, isLoading: false, error: null, refresh: () => {} }, resourceActivation: {}, pluginToggle: { isToggling: () => false, handleToggle: vi.fn() } };
const atlasRow = (status: { enabled?: boolean; loaded?: boolean }) => ({
  id: "atlasx",
  displayName: "Atlas X",
  firstParty: true,
  status,
  claims: [{ slot: "settings-section", placement: { kind: "embed" as const, page: "library", title: "Skill Atlas" } }],
});
const ctx = (row: ReturnType<typeof atlasRow>, libraryTab: string) => ({
  ...base,
  libraryTab,
  pluginRows: [row],
  placements: resolveSettingsPlacements([row], RESERVED_SETTINGS_LABELS),
});

describe("Library › Skills embedded plugin section (19.125 AE125)", () => {
  it("AE125: an enabled plugin placed on library renders its section on the Skills tab", () => {
    renderSettingsPage(<LibraryPage />, {}, ctx(atlasRow({ enabled: true, loaded: true }), "skills"));
    expect(screen.getByTestId("embedded-plugin-atlasx")).toBeTruthy();
    expect(screen.getByTestId("slot-atlasx")).toBeTruthy();
  });

  it("AE125: a disabled plugin → no section, but its add-on switch stays under Advanced", () => {
    renderSettingsPage(<LibraryPage />, {}, ctx(atlasRow({ enabled: false }), "skills"));
    expect(screen.queryByTestId("embedded-plugin-atlasx")).toBeNull();
    expect(screen.getByTestId("settings-advanced")).toBeTruthy();
  });

  it("AE125: other tabs carry no embedded section", () => {
    renderSettingsPage(<LibraryPage />, {}, ctx(atlasRow({ enabled: true, loaded: true }), "agents"));
    expect(screen.queryByTestId("embedded-plugin-atlasx")).toBeNull();
  });
});
