/**
 * Settings › Sessions › Focus section: the on/off switch plus a link to the Focus profile editor on
 * Session cards. See changes: add-focus-mode-and-card-block-toggles, settings-fixes-r2 (D7).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CardSectionsProvider } from "../../lib/state/CardSectionsContext.js";
import { FocusSettingsSection } from "../settings/FocusSettingsSection.js";

afterEach(cleanup);

function renderSection(prefs: CardSectionPrefs, ctx: Record<string, unknown> = {}) {
  const send = vi.fn();
  const loc = memoryLocation({ path: "/settings/sessions", record: true });
  render(
    <Router hook={loc.hook}>
      <PluginContextProvider registry={createSlotRegistry()}>
        <CardSectionsProvider value={{ prefs, send, ...ctx }}>
          <FocusSettingsSection />
        </CardSectionsProvider>
      </PluginContextProvider>
    </Router>,
  );
  return { send, loc };
}

describe("FocusSettingsSection", () => {
  it("switch reflects and toggles Focus", () => {
    const { send } = renderSection({});
    const sw = screen.getByTestId("focus-settings-switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(send).toHaveBeenLastCalledWith({ type: "set_focus_mode", enabled: true });
  });

  // test-plan #E26
  it("E26: only the switch and an enabled Edit Focus profile link, which opens the Focus tab", () => {
    const { loc } = renderSection({ focus: { enabled: false } });
    expect(screen.getByTestId("focus-settings-switch")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More actions for Focus profile" })).toBeNull();
    expect(screen.queryByTestId("focus-customize")).toBeNull();
    expect(screen.queryByTestId("focus-profile-label")).toBeNull();
    const link = screen.getByTestId("focus-edit-profile") as HTMLButtonElement;
    expect(link.disabled).toBe(false);
    fireEvent.click(link);
    expect(loc.history?.at(-1)).toBe("/settings/session-cards?view=focus");
  });

  it("the switch is disabled while disconnected; the link stays usable", () => {
    renderSection({}, { connected: false });
    expect((screen.getByTestId("focus-settings-switch") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("focus-edit-profile") as HTMLButtonElement).disabled).toBe(false);
  });
});
