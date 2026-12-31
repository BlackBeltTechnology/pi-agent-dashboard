/**
 * Tests for OpenSpecProfileSection — change: add-openspec-profile-settings.
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = {
  saveOpenSpecConfig: vi.fn<(...a: any[]) => Promise<void>>(async () => {}),
  runOpenSpecUpdate: vi.fn<(...a: any[]) => Promise<any[]>>(async () => []),
  fetchUpdateStatus: vi.fn<(...a: any[]) => Promise<any[]>>(async () => [
    { cwd: "/proj/stale", status: "needs-update" },
    { cwd: "/proj/fresh", status: "up-to-date" },
  ]),
  // Default: global config is core. Individual tests override before render.
  fetchGlobalOpenSpecConfig: vi.fn<(...a: any[]) => Promise<any>>(async () => ({
    profile: "core", delivery: "both",
    workflows: ["propose", "explore", "apply", "archive"],
  })),
};

vi.mock("../../lib/openspec/openspec-config-api.js", () => ({
  saveOpenSpecConfig: (...a: any[]) => api.saveOpenSpecConfig(...a),
  runOpenSpecUpdate: (...a: any[]) => api.runOpenSpecUpdate(...a),
  fetchUpdateStatus: (...a: any[]) => api.fetchUpdateStatus(...a),
  fetchGlobalOpenSpecConfig: (...a: any[]) => api.fetchGlobalOpenSpecConfig(...a),
}));

import {
  type RegisteredSource,
  SettingsDraftProvider,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { OpenSpecProfileSection } from "../openspec/OpenSpecProfileSection.js";

// Renders the section inside a draft registry and returns the live source map
// so tests can assert dirtiness and drive the unified-Save commit().
function renderWithDraft(ui: React.ReactElement) {
  const sources = new Map<string, RegisteredSource>();
  const registry = {
    upsert: (id: string, s: RegisteredSource) => { sources.set(id, s); },
    remove: (id: string) => { sources.delete(id); },
  };
  render(<SettingsDraftProvider registry={registry}>{ui}</SettingsDraftProvider>);
  return sources;
}

beforeEach(() => {
  api.saveOpenSpecConfig.mockClear();
  api.runOpenSpecUpdate.mockClear();
  api.fetchUpdateStatus.mockClear();
  api.fetchGlobalOpenSpecConfig.mockClear();
});
afterEach(cleanup);

describe("OpenSpecProfileSection", () => {
  it("shows a loading state with no profile pre-selected, then reflects the saved core profile", async () => {
    render(<OpenSpecProfileSection />);
    // Before the config resolves: loading shown, no radio authoritatively selected.
    expect(screen.getByTestId("profile-loading")).toBeTruthy();
    expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("core");
    // After resolve (default mock = core), the core radio reflects the saved value.
    await waitFor(() =>
      expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("core"),
    );
    // Custom chips are only rendered for the Custom profile.
    expect(screen.queryByTestId("workflow-multiselect")).toBeNull();
  });

  it("reflects the saved expanded profile after load", async () => {
    api.fetchGlobalOpenSpecConfig.mockResolvedValueOnce({
      profile: "expanded", delivery: "both",
      workflows: ["propose", "explore", "new", "continue", "ff", "apply", "verify", "sync", "archive", "bulk-archive", "onboard"],
    });
    render(<OpenSpecProfileSection />);
    await waitFor(() =>
      expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("expanded"),
    );
    // The expanded preset's flows are described under the Select (chips are Custom-only).
    expect(screen.getByTestId("profile-flows").textContent).toContain("verify");
  });

  it("retries a transient failure, then shows the saved profile", async () => {
    api.fetchGlobalOpenSpecConfig
      .mockRejectedValueOnce(new Error("HTTP 503"))
      .mockResolvedValueOnce({
        profile: "expanded", delivery: "both",
        workflows: ["propose", "explore", "new", "continue", "ff", "apply", "verify", "sync", "archive", "bulk-archive", "onboard"],
      });
    render(<OpenSpecProfileSection />);
    await waitFor(() =>
      expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("expanded"),
    );
    // First attempt failed, retry succeeded.
    expect(api.fetchGlobalOpenSpecConfig).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("profile-error")).toBeNull();
  });

  it("surfaces an error (never a hardcoded core) when the load keeps failing", async () => {
    api.fetchGlobalOpenSpecConfig.mockRejectedValue(new Error("HTTP 503"));
    render(<OpenSpecProfileSection />);
    await waitFor(() => expect(screen.getByTestId("profile-error")).toBeTruthy());
    // No profile is presented as the saved value after a persistent failure.
    expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("core");
    // The three options are still offered; nothing beyond the default is claimed.
    expect((screen.getByTestId("profile-select") as HTMLSelectElement).options).toHaveLength(3);
    expect(screen.getByTestId("profile-load-retry")).toBeTruthy();
  });

  it("initializes from the current global config (custom) on mount", async () => {
    api.fetchGlobalOpenSpecConfig.mockResolvedValueOnce({
      profile: "custom", delivery: "both",
      workflows: ["propose", "apply"],
    });
    render(<OpenSpecProfileSection />);
    await waitFor(() =>
      expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("custom"),
    );
    // Reflects fetched workflows: propose+apply on, others off.
    expect(screen.getByTestId("wf-chip-propose").dataset.on).toBe("true");
    expect(screen.getByTestId("wf-chip-apply").dataset.on).toBe("true");
    expect(screen.getByTestId("wf-chip-explore").dataset.on).toBe("false");
  });

  it("selecting Custom enables the multiselect", () => {
    render(<OpenSpecProfileSection />);
    fireEvent.change(screen.getByTestId("profile-select"), { target: { value: "custom" } });
    expect(screen.getByTestId("workflow-multiselect").className).not.toContain("pointer-events-none");
  });

  it("buffers the selected profile and the unified Save commit() posts it", async () => {
    api.fetchGlobalOpenSpecConfig.mockResolvedValue({
      profile: "core", delivery: "both",
      workflows: ["propose", "explore", "apply", "archive"],
    });
    const sources = renderWithDraft(<OpenSpecProfileSection />);
    await waitFor(() =>
      expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("core"),
    );
    fireEvent.change(screen.getByTestId("profile-select"), { target: { value: "expanded" } });
    // Selecting a profile must NOT autosave — it buffers into the draft.
    expect(api.saveOpenSpecConfig).not.toHaveBeenCalled();
    await waitFor(() => expect(sources.get("openspec-profile")?.isDirty).toBe(true));
    await sources.get("openspec-profile")!.commit();
    const [profile, workflows] = api.saveOpenSpecConfig.mock.calls[0];
    expect(profile).toBe("expanded");
    expect(workflows).toContain("verify");
    expect(workflows).toHaveLength(11);
  });

  it("custom toggling chips buffers and commit() posts the changed set", async () => {
    api.fetchGlobalOpenSpecConfig.mockResolvedValue({
      profile: "core", delivery: "both",
      workflows: ["propose", "explore", "apply", "archive"],
    });
    const sources = renderWithDraft(<OpenSpecProfileSection />);
    await waitFor(() =>
      expect((screen.getByTestId("profile-select") as HTMLSelectElement).value).toBe("core"),
    );
    fireEvent.change(screen.getByTestId("profile-select"), { target: { value: "custom" } });
    // core seed → toggle off 'apply', toggle on 'verify'
    fireEvent.click(screen.getByTestId("wf-chip-apply"));
    fireEvent.click(screen.getByTestId("wf-chip-verify"));
    expect(api.saveOpenSpecConfig).not.toHaveBeenCalled();
    await waitFor(() => expect(sources.get("openspec-profile")?.isDirty).toBe(true));
    await sources.get("openspec-profile")!.commit();
    const [profile, workflows] = api.saveOpenSpecConfig.mock.calls[0];
    expect(profile).toBe("custom");
    expect(workflows).not.toContain("apply");
    expect(workflows).toContain("verify");
  });

  it("per-cwd list starts collapsed and expands on toggle", async () => {
    render(<OpenSpecProfileSection />);
    await waitFor(() => expect(api.fetchUpdateStatus).toHaveBeenCalled());
    expect(screen.queryByTestId("cwd-list")).toBeNull();
    fireEvent.click(screen.getByTestId("collapse-toggle"));
    expect(screen.getByTestId("cwd-list")).toBeTruthy();
  });

  it("shows staleness badges and gates the per-cwd Update button", async () => {
    render(<OpenSpecProfileSection />);
    await waitFor(() => expect(api.fetchUpdateStatus).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("collapse-toggle"));
    expect(screen.getByTestId("status-badge-/proj/stale").textContent).toContain("needs update");
    expect(screen.getByTestId("status-badge-/proj/fresh").textContent).toContain("up to date");
    // fresh project's Update button disabled; stale one enabled
    expect((screen.getByTestId("update-btn-/proj/fresh") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("update-btn-/proj/stale") as HTMLButtonElement).disabled).toBe(false);
  });

  it("Update all triggers a bulk update", async () => {
    render(<OpenSpecProfileSection />);
    fireEvent.click(screen.getByTestId("update-all-btn"));
    await waitFor(() => expect(api.runOpenSpecUpdate).toHaveBeenCalledWith({ all: true }));
  });

  // See change: upgrade-openspec-cli-2 (test-plan #F1).
  it("Update all lists the failed projects with the CLI's message until a clean run", async () => {
    api.runOpenSpecUpdate
      .mockResolvedValueOnce([
        { cwd: "/proj/a", success: true },
        { cwd: "/proj/b", success: false, error: "Global skills were left unchanged" },
      ])
      .mockResolvedValueOnce([
        { cwd: "/proj/a", success: true },
        { cwd: "/proj/b", success: true },
      ]);
    render(<OpenSpecProfileSection />);
    fireEvent.click(screen.getByTestId("update-all-btn"));
    const box = await screen.findByTestId("update-failures");
    expect(box.textContent).toContain("/proj/b");
    expect(box.textContent).toContain("Global skills were left unchanged");
    expect(box.textContent).not.toContain("/proj/a");
    await waitFor(() => expect((screen.getByTestId("update-all-btn") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTestId("update-all-btn"));
    await waitFor(() => expect(api.runOpenSpecUpdate).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId("update-failures")).toBeNull());
  });

  it("per-cwd Update posts that cwd", async () => {
    render(<OpenSpecProfileSection />);
    await waitFor(() => expect(api.fetchUpdateStatus).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId("collapse-toggle"));
    fireEvent.click(screen.getByTestId("update-btn-/proj/stale"));
    await waitFor(() => expect(api.runOpenSpecUpdate).toHaveBeenCalledWith({ cwd: "/proj/stale" }));
  });
});
