/** Scenario 19.125 (AE125): Skill Atlas entry points — Library › Skills only. See change: redesign-settings-ux-and-onboarding. */
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../resource/ScopedResourceGrid.js", () => ({ ScopedResourceGrid: () => <div data-testid="grid" /> }));

import { LibraryPage } from "../LibraryPage.js";
import { renderSettingsPage } from "./page-harness.js";

afterEach(cleanup);
const base = { piResources: { data: null, isLoading: false, error: null, refresh: () => {} }, resourceActivation: {} };
const atlasRow = (status: { enabled?: boolean; loaded?: boolean }) => ({ id: "skill-atlas", displayName: "Skill Atlas", status, claims: [] });

describe("Library › Skills Skill Atlas button (19.125 AE125)", () => {
  it("AE125: enabled add-on → a Skill Atlas button on the Skills tab that opens /atlas", () => {
    const { requestRailNavigate } = renderSettingsPage(<LibraryPage />, {}, { ...base, libraryTab: "skills", pluginRows: [atlasRow({ enabled: true, loaded: true })] });
    fireEvent.click(screen.getByRole("button", { name: "Skill Atlas" }));
    expect(requestRailNavigate).toHaveBeenCalledWith("/atlas");
  });

  it("AE125: disabled add-on → no button", () => {
    renderSettingsPage(<LibraryPage />, {}, { ...base, libraryTab: "skills", pluginRows: [atlasRow({ enabled: false })] });
    expect(screen.queryByRole("button", { name: "Skill Atlas" })).toBeNull();
  });

  it("AE125: other tabs carry no Skill Atlas button", () => {
    renderSettingsPage(<LibraryPage />, {}, { ...base, libraryTab: "agents", pluginRows: [atlasRow({ enabled: true, loaded: true })] });
    expect(screen.queryByRole("button", { name: "Skill Atlas" })).toBeNull();
  });
});
