/**
 * Settings › Chat › Tool calls: the three-way "Tool groups" choice (one control
 * for two stored booleans) and "Open the last call's output".
 * Harness glue copied from settings-chat-display-new-controls.test.tsx.
 * See change: keep-last-tool-call-open (test-plan F21).
 */
import { DISPLAY_PRESETS, type DisplayPrefs } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DisplayPrefsProvider } from "../../../lib/state/DisplayPrefsContext.js";
import { SettingsPanel } from "../SettingsPanel.js";

const { fetchAutoInitWorktreePref, setAutoInitWorktreePref } = vi.hoisted(() => ({
  fetchAutoInitWorktreePref: vi.fn(),
  setAutoInitWorktreePref: vi.fn(),
}));
vi.mock("../../../lib/git/git-api.js", async () => {
  const actual = await vi.importActual<typeof import("../../../lib/git/git-api.js")>("../../../lib/git/git-api.js");
  return { ...actual, fetchAutoInitWorktreePref, setAutoInitWorktreePref };
});
vi.mock("../../../lib/api/model-proxy-api.js", () => ({
  listApiKeys: vi.fn().mockResolvedValue({ keys: [], revoked: [] }),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn().mockResolvedValue(undefined),
  deleteApiKey: vi.fn().mockResolvedValue(undefined),
  refreshRegistry: vi.fn().mockResolvedValue(undefined),
}));

const mockConfig = {
  port: 8000,
  piPort: 9999,
  autoStart: true,
  autoShutdown: true,
  shutdownIdleSeconds: 300,
  spawnStrategy: "headless",
  tunnel: { enabled: true, watchdog: { enabled: true, intervalMs: 30000, failureThreshold: 3, probeTimeoutMs: 5000 } },
  devBuildOnReload: false,
  dashboardName: "",
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};

const patches: DisplayPrefs[] = [];
const mockFetch = () =>
  vi.fn().mockImplementation((url: string, options?: { method?: string; body?: string }) => {
    const ok = (body: unknown) => Promise.resolve({ ok: true, json: () => Promise.resolve(body) });
    if (url === "/api/config" && !options?.method) return ok({ success: true, data: mockConfig });
    if (url === "/api/custom-event-groups") return ok({ groups: [] });
    if (url === "/api/preferences/display" && options?.method === "PATCH") {
      patches.push(JSON.parse(options.body ?? "{}"));
      return ok({ success: true });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  });

async function openChatPage(global: Partial<DisplayPrefs>) {
  render(
    <DisplayPrefsProvider value={{ global: { ...DISPLAY_PRESETS.standard, ...global }, getSessionOverride: () => undefined }}>
      <SettingsPanel />
    </DisplayPrefsProvider>,
  );
  await waitFor(() => screen.getByTestId("appearance-theme-section"));
  fireEvent.click(within(screen.getByTestId("settings-nav-rail")).getByRole("button", { name: "Chat" }));
  await waitFor(() => screen.getByTestId("chat-tool-groups"));
}
const groups = () => within(screen.getByRole("radiogroup", { name: "Tool groups" }));
const selected = () => groups().getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent);
const openLast = () => screen.getByRole("switch", { name: "Open the last call's output" }) as HTMLButtonElement;
const saveButton = () => screen.queryByRole("button", { name: /^Save/ }) as HTMLButtonElement | null;
const isDirty = () => saveButton() !== null && !saveButton()?.disabled;

describe("Settings › Chat: tool groups choice", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    patches.length = 0;
    fetchAutoInitWorktreePref.mockResolvedValue(false);
    setAutoInitWorktreePref.mockResolvedValue(true);
    window.history.replaceState({}, "", "/settings/appearance");
    global.fetch = mockFetch() as never;
  });
  afterEach(cleanup);

  it("F21: shows a stored Folded, buffers Keep last open, and saves both fields", async () => {
    await openChatPage({ toolGroupDefaultCollapsed: true });
    expect(groups().getAllByRole("radio").map((r) => r.textContent)).toEqual(["Auto", "Keep last open", "Folded"]);
    expect(selected()).toEqual(["Folded"]);
    expect(isDirty()).toBe(false);

    fireEvent.click(groups().getByRole("radio", { name: "Keep last open" }));
    expect(selected()).toEqual(["Keep last open"]);
    await waitFor(() => expect(isDirty()).toBe(true));
    expect(patches).toEqual([]);

    fireEvent.click(saveButton() as HTMLButtonElement);
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ toolGroupDefaultCollapsed: false, keepLastToolGroupOpen: true });
  });

  it("the output switch is disabled, with its value kept, while tool results are hidden", async () => {
    await openChatPage({ openLastToolCall: true });
    expect(openLast().disabled).toBe(false);
    expect(openLast().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("switch", { name: "Show what a tool returned" }));
    expect(openLast().disabled).toBe(true);
    expect(openLast().getAttribute("aria-checked")).toBe("true");
  });
});
