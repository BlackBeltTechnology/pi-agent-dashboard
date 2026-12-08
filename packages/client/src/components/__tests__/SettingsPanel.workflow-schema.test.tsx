/**
 * Settings → OpenSpec → Workflow Schema: the default switch is a Save-Bar
 * draft; per-cwd actions are not. test-plan #F5 (+ #F6 Save Bar never opens).
 * Harness glue copied from ./SettingsPanel.test.tsx.
 * See change: add-pi-spec-driven-schema.
 */
import type { OpenSpecData } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenSpecMapContext } from "../../lib/openspec/OpenSpecMapContext.js";
import { SettingsPanel } from "../settings/SettingsPanel.js";

const { fetchAutoInitWorktreePref, setAutoInitWorktreePref } = vi.hoisted(() => ({
  fetchAutoInitWorktreePref: vi.fn(),
  setAutoInitWorktreePref: vi.fn(),
}));
vi.mock("../../lib/git/git-api.js", async () => {
  const actual = await vi.importActual<typeof import("../../lib/git/git-api.js")>("../../lib/git/git-api.js");
  return { ...actual, fetchAutoInitWorktreePref, setAutoInitWorktreePref, fetchWorktrees: vi.fn().mockResolvedValue([]) };
});

const mockConfig = {
  port: 8000,
  piPort: 9999,
  autoStart: true,
  autoShutdown: true,
  shutdownIdleSeconds: 300,
  spawnStrategy: "headless",
  tunnel: { enabled: true },
  devBuildOnReload: false,
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
  openspec: { enabled: true, workflowSchema: { defaultForNewProjects: false } },
};

let puts: any[];
let schemaPosts: number;

beforeEach(() => {
  puts = [];
  schemaPosts = 0;
  fetchAutoInitWorktreePref.mockResolvedValue(false);
  setAutoInitWorktreePref.mockResolvedValue(true);
  window.history.replaceState({}, "", "/settings/openspec");
  global.fetch = vi.fn().mockImplementation((url: string, options?: any) => {
    if (url === "/api/config" && options?.method === "PUT") {
      puts.push(JSON.parse(options.body));
      return Promise.resolve({ json: () => Promise.resolve({ success: true }) });
    }
    if (url === "/api/config") {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: mockConfig }) });
    }
    if (url === "/api/openspec/workflow-schema") schemaPosts++;
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  }) as typeof fetch;
});
afterEach(cleanup);

/** The schema block lives under the page's Advanced disclosure (mock `settings-openspec`). */
async function openAdvanced() {
  fireEvent.click(await screen.findByRole("button", { name: /Advanced/ }));
}

describe("SettingsPanel — OpenSpec Workflow Schema section", () => {
  it("#F5 the default switch is a draft: no request until Save, then PUT /api/config", async () => {
    render(<SettingsPanel />);
    await openAdvanced();
    const sw = await screen.findByRole("switch", { name: /default for new projects/i });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByTestId("save-btn")).toBeNull();

    fireEvent.click(sw);
    expect(puts).toHaveLength(0);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    const save = (await screen.findAllByTestId("save-btn"))[0];

    fireEvent.click(save);
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0].openspec.workflowSchema.defaultForNewProjects).toBe(true);
  });

  it("#F6 a per-cwd action never opens the Save Bar", async () => {
    const map = new Map<string, OpenSpecData>([
      ["/repo/a", { initialized: true, changes: [], workflowSchema: { configured: null, generated: "none", missing: false, unpinnedChanges: [], affectedChanges: [], projectSchemas: [] } } as OpenSpecData],
    ]);
    render(
      <OpenSpecMapContext.Provider value={map}>
        <SettingsPanel />
      </OpenSpecMapContext.Provider>,
    );
    await openAdvanced();
    fireEvent.click(await screen.findByTestId("workflow-schema-enable-/repo/a"));
    fireEvent.click(await screen.findByTestId("workflow-schema-confirm-action"));
    await waitFor(() => expect(schemaPosts).toBe(1));
    expect(screen.queryByTestId("save-btn")).toBeNull();
    expect(puts).toHaveLength(0);
  });

  // #U10 — deep link: focus lands on the card heading once the status hydrates.
  it("#U10 deep link focuses the target card heading and shows the 'Opened from folder' caption after hydration", async () => {
    window.history.replaceState({}, "", "/settings/openspec?cwd=/repo/a#workflow-schema");
    const status = { configured: null, generated: "none", missing: false, unpinnedChanges: [], affectedChanges: [], projectSchemas: [] };
    const hydrated = new Map<string, OpenSpecData>([
      ["/repo/a", { initialized: true, changes: [], workflowSchema: status } as OpenSpecData],
      ["/repo/b", { initialized: true, changes: [], workflowSchema: status } as OpenSpecData],
    ]);
    const ui = (map: Map<string, OpenSpecData>) => (
      <OpenSpecMapContext.Provider value={map}>
        <SettingsPanel />
      </OpenSpecMapContext.Provider>
    );
    const { rerender } = render(ui(new Map()));
    // The `#workflow-schema` deep link opens the Advanced disclosure it lives in.
    await screen.findByRole("switch", { name: /default for new projects/i });
    expect(screen.getByRole("button", { name: /Advanced/ }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByText("Opened from folder")).toBeNull();

    rerender(ui(hydrated));
    const heading = await screen.findByRole("heading", { name: "a" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByText("Opened from folder")).toBeTruthy();
    expect(screen.getAllByText("Opened from folder")).toHaveLength(1);
  });
});
