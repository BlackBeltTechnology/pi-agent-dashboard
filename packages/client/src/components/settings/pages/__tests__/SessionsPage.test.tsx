/** Scenario 19.26 (AE26): Sessions shows the Default model as a read-only link row. See change: redesign-settings-ux-and-onboarding (task 12.3). */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionsPage } from "../SessionsPage.js";
import { renderSettingsPage } from "./page-harness.js";

vi.mock("../../PushNotificationsSection.js", () => ({ PushNotificationsSection: () => null }));
vi.mock("../../FocusSettingsSection.js", () => ({ FocusSettingsSection: () => null }));
vi.mock("../../RetrySettingsSection.js", () => ({ RetrySettingsSection: () => null }));
afterEach(cleanup);

describe("Sessions page", () => {
  it("AE26: Default model is a read-only link row to Models", () => {
    const stub = {
      archiveDaysInvalid: false, archiveSweepInvalid: false, gitSourceReadout: null, groupByPrefs: undefined, onSetDefaultGroupBy: undefined,
      setArchiveDaysInvalid: vi.fn(), setArchiveSweepInvalid: vi.fn(), setSessionHeapInvalid: vi.fn(), setSpawnTimeoutInvalid: vi.fn(), spawnTimeoutInvalid: false,
    };
    const { requestRailNavigate } = renderSettingsPage(<SessionsPage />, {
      defaultModel: "anthropic/claude-sonnet-5-5", defaultThinkingLevel: "medium", spawnStrategy: "headless",
    } as never, stub);
    const row = screen.getByTestId("sessions-default-model-row");
    expect(row.textContent).toContain("Default model");
    expect(row.textContent).toContain("claude-sonnet-5-5");
    expect(row.textContent).toContain("thinking medium");
    expect(screen.queryByRole("combobox", { name: /default model/i })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /thinking/i })).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: "Open in Models" }));
    expect(requestRailNavigate).toHaveBeenCalledWith("/settings/default-model");
    fireEvent.click(within(row).getByRole("button", { name: /Default model/ }));
    expect(screen.getByText(/brand-new sessions/)).toBeTruthy();
    expect(screen.getByText(/resumed session keeps its own model/)).toBeTruthy();
  });
});
