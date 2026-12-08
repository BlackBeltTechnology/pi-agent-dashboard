/** Scenario 19.26 (AE26): Sessions shows the Default model as a read-only link row. See change: redesign-settings-ux-and-onboarding (task 12.3). */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionsPage } from "../SessionsPage.js";
import { renderSettingsPage } from "./page-harness.js";

vi.mock("../../PushNotificationsSection.js", () => ({ PushNotificationsSection: () => null }));
vi.mock("../../FocusSettingsSection.js", () => ({ FocusSettingsSection: () => null }));
vi.mock("../../RetrySettingsSection.js", () => ({ RetrySettingsSection: () => null }));
afterEach(cleanup);

const STUB = () => ({
  archiveDaysInvalid: false, archiveSweepInvalid: false, gitSourceReadout: null, groupByPrefs: undefined, onSetDefaultGroupBy: undefined,
  setArchiveDaysInvalid: vi.fn(), setArchiveSweepInvalid: vi.fn(), setSessionHeapInvalid: vi.fn(), setSpawnTimeoutInvalid: vi.fn(), spawnTimeoutInvalid: false,
});

describe("Sessions page layout (task 12.3)", () => {
  it("lists six sections in order, Advanced collapsed", () => {
    renderSettingsPage(<SessionsPage />, { spawnStrategy: "headless" } as never, STUB());
    const titles = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(["New sessions", "Session list", "Worktrees", "Reliability", "Notifications"]);
    const adv = screen.getByTestId("settings-advanced");
    expect(within(adv).getByRole("button", { name: /Advanced/ }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Memory limit per session")).toBeNull();
  });

  it("peek is greyed outside the accordion list; sweep is greyed while archiving is off", () => {
    renderSettingsPage(<SessionsPage />, { folderListMode: "classic", spawnStrategy: "headless", sessionList: { archiveAfterDays: 0 } } as never, STUB());
    expect((screen.getByTestId("sessions-peek-switch") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("sessions-peek-note").textContent).toContain("accordion");
    expect((screen.getByTestId("sessions-archive-sweep-input") as HTMLInputElement).disabled).toBe(true);
  });

  it("a bad connect time shows the error at the field and flags the controller", () => {
    const stub = STUB();
    renderSettingsPage(<SessionsPage />, { spawnStrategy: "headless", spawnRegisterTimeoutMs: 30000 } as never, stub);
    fireEvent.change(screen.getByTestId("sessions-spawn-timeout-input"), { target: { value: "3000" } });
    expect(screen.getByTestId("sessions-spawn-timeout-error").textContent).toMatch(/5000 to 120000/);
    expect(stub.setSpawnTimeoutInvalid).toHaveBeenLastCalledWith(true);
  });
});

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
