/**
 * The "Folder" section on Folder settings (option A): Remove from sidebar / Pin, Project setup n/N ● update,
 * Refresh folder, Index now. See change: redesign-settings-ux-and-onboarding (task 16.3; scenario 19.57 AE57).
 */
import { type FolderMenuContribution, useFolderMenuItem, useFolderMenuRefresher } from "@blackbelt-technology/dashboard-plugin-runtime";
import { CurrentPluginLayer, createFolderMenuStore, createSlotRegistry, FolderMenuProvider, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiDatabaseRefreshOutline } from "@mdi/js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorktreeInitStatus } from "../../../lib/git/git-api.js";

const initStatus = vi.hoisted(() => ({ value: null as WorktreeInitStatus | null }));
vi.mock("../../../hooks/useInitStatus.js", () => ({ useInitStatus: () => ({ status: initStatus.value, refetch: () => {} }) }));

import { FolderActionsSection, type FolderSettingsActions } from "../FolderActionsSection.js";

afterEach(() => { cleanup(); initStatus.value = null; });
const CWD = "/Users/demo/Projects/pi-agent-dashboard";
const checklist = (present: number, total = 5) => Array.from({ length: total }, (_, i) => ({ id: `a${i}`, label: `a${i}`, present: i < present, required: false }));
const status = (present: number | null, setupOutdated?: boolean) => ({ hasHook: false, checklist: present === null ? undefined : checklist(present), ...(setupOutdated ? { setupOutdated } : {}) }) as unknown as WorktreeInitStatus;
const live = (id: string): DashboardSession => ({ id, cwd: CWD, status: "streaming", name: `Session ${id}` } as unknown as DashboardSession);

function actions(over: Partial<FolderSettingsActions> = {}): FolderSettingsActions {
  return { pinned: true, liveSessions: [], send: vi.fn(), onPin: vi.fn(), onUnpin: vi.fn(), onRemoveFromWorkspace: vi.fn(), onShutdown: vi.fn(), onInitializeProject: vi.fn(), ...over };
}
function Maintenance({ item }: { item: FolderMenuContribution }) {
  useFolderMenuItem(CWD, item);
  return null;
}
function Refresher({ fn }: { fn: () => void }) {
  useFolderMenuRefresher(CWD, fn);
  return null;
}
function mount(a: FolderSettingsActions, extra?: React.ReactNode, store = createFolderMenuStore()) {
  return render(
    <FolderMenuProvider store={store}>
      <FolderActionsSection cwd={CWD} actions={a} />
      <CurrentPluginLayer pluginId="kb-plugin">{extra}</CurrentPluginLayer>
    </FolderMenuProvider>,
  );
}
const text = () => screen.getByTestId("folder-actions-section").textContent ?? "";

describe("Folder section — ownership (AE57)", () => {
  it("AE57: a pinned folder offers Remove from sidebar, never Pin or Unpin", () => {
    mount(actions());
    expect(screen.getByTestId("folder-remove-btn").textContent).toContain("Remove from sidebar");
    expect(screen.queryByTestId("folder-pin-btn")).toBeNull();
    expect(text()).not.toMatch(/Unpin/);
    fireEvent.click(screen.getByTestId("folder-remove-btn"));
    expect(screen.queryByTestId("remove-from-sidebar-confirm")).toBeNull();
  });

  it("AE57: an unpinned top-level folder offers Pin", () => {
    const a = actions({ pinned: false });
    mount(a);
    expect(screen.queryByTestId("folder-remove-btn")).toBeNull();
    fireEvent.click(screen.getByTestId("folder-pin-btn"));
    expect(a.onPin).toHaveBeenCalledWith(CWD);
  });

  it("AE57: a workspace-owned folder offers Remove from sidebar only", () => {
    const a = actions({ pinned: false, workspaceId: "ws1" });
    mount(a);
    expect(screen.queryByTestId("folder-pin-btn")).toBeNull();
    fireEvent.click(screen.getByTestId("folder-remove-btn"));
    expect(a.onRemoveFromWorkspace).toHaveBeenCalledWith("ws1", CWD);
    expect(a.onUnpin).not.toHaveBeenCalled();
  });

  it("AE57: with live sessions Remove asks first (listing every live session) and sends nothing until confirmed", () => {
    const a = actions({ liveSessions: [live("s1"), live("s2")] });
    mount(a);
    fireEvent.click(screen.getByTestId("folder-remove-btn"));
    const dialog = screen.getByTestId("remove-from-sidebar-confirm");
    expect(within(dialog).getByTestId("remove-from-sidebar-session-s1")).toBeTruthy();
    expect(within(dialog).getByTestId("remove-from-sidebar-session-s2")).toBeTruthy();
    expect(a.onUnpin).not.toHaveBeenCalled();
    expect(a.onShutdown).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("remove-from-sidebar-confirm-action"));
    expect(a.onShutdown).toHaveBeenCalledTimes(2);
    expect(a.onUnpin).toHaveBeenCalledWith(CWD);
  });
});

describe("Folder section — Project setup (AE57)", () => {
  it.each([
    [5, false, "Project setup… 5/5", false],
    [3, true, "Project setup… 3/5", true],
    [null, false, "Project setup…", false],
  ] as const)("AE57: checklist %s, outdated %s → %s, update badge %s", (present, outdated, label, badge) => {
    initStatus.value = status(present, outdated);
    mount(actions());
    expect(screen.getByTestId("folder-setup-btn").textContent?.replace(/\s+/g, " ").replace("●update", "").trim()).toBe(label);
    expect(!!screen.queryByTestId("folder-setup-update")).toBe(badge);
  });

  it("AE57: Project setup spawns the interactive project-init session", () => {
    const a = actions();
    mount(a);
    fireEvent.click(screen.getByTestId("folder-setup-btn"));
    expect(a.onInitializeProject).toHaveBeenCalledWith(CWD);
  });
});

describe("Folder section — Refresh folder and Index now (AE57)", () => {
  it("AE57: Refresh folder sends the folder refresh request and runs each mounted refresher once", () => {
    const a = actions();
    const goals = vi.fn(); const automations = vi.fn();
    mount(a, <><Refresher fn={goals} /><Refresher fn={automations} /></>);
    fireEvent.click(screen.getByTestId("folder-refresh-btn"));
    expect(a.send).toHaveBeenCalledWith({ type: "openspec_refresh", cwd: CWD });
    expect(goals).toHaveBeenCalledTimes(1);
    expect(automations).toHaveBeenCalledTimes(1);
  });

  it("AE57: Refresh folder still sends the request with no section mounted", () => {
    const a = actions();
    mount(a);
    fireEvent.click(screen.getByTestId("folder-refresh-btn"));
    expect(a.send).toHaveBeenCalledWith({ type: "openspec_refresh", cwd: CWD });
  });

  it("AE57: Index now renders from the maintenance contribution; a KB error reads Retry index", () => {
    const onSelect = vi.fn();
    const store = createFolderMenuStore();
    const { rerender } = mount(actions(), <Maintenance item={{ id: "kb-reindex", group: "maintenance", label: "Index now", icon: mdiDatabaseRefreshOutline, onSelect }} />, store);
    fireEvent.click(screen.getByTestId("folder-maintenance-kb-reindex"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("folder-row-kb-reindex").textContent).toContain("Index now");
    rerender(
      <FolderMenuProvider store={store}>
        <FolderActionsSection cwd={CWD} actions={actions()} />
        <CurrentPluginLayer pluginId="kb-plugin"><Maintenance item={{ id: "kb-reindex", group: "maintenance", label: "Retry index", icon: mdiDatabaseRefreshOutline, onSelect }} /></CurrentPluginLayer>
      </FolderMenuProvider>,
    );
    expect(screen.getByTestId("folder-maintenance-kb-reindex").textContent).toContain("Retry index");
  });

  it("renders no Index now row when no maintenance contribution is registered", () => {
    mount(actions());
    expect(screen.queryByTestId("folder-row-kb-reindex")).toBeNull();
  });
});

// See change: redesign-kb-folder-page-and-stale-resolver (task 2.5; test-plan #F9, L1 half).
describe("Folder section — maintenance items with a home page", () => {
  const item = (): FolderMenuContribution => ({ id: "kb-reindex", group: "maintenance", label: "Index now", icon: mdiDatabaseRefreshOutline, onSelect: vi.fn(), homePage: true });
  function mountWith(claimed: boolean) {
    const registry = createSlotRegistry();
    if (claimed) registry.addClaim({ pluginId: "kb-plugin", priority: 100, slot: "folder-settings-page", label: "Knowledge base" });
    return render(
      <PluginContextProvider registry={registry}>
        <FolderMenuProvider store={createFolderMenuStore()}>
          <FolderActionsSection cwd={CWD} actions={actions()} />
          <CurrentPluginLayer pluginId="kb-plugin"><Maintenance item={item()} /></CurrentPluginLayer>
        </FolderMenuProvider>
      </PluginContextProvider>,
    );
  }

  it("omits a homePage item whose plugin has a folder page (the page renders the action)", () => {
    mountWith(true);
    expect(screen.queryByTestId("folder-maintenance-kb-reindex")).toBeNull();
  });

  it("keeps it when the plugin has no folder page (homePage ignored)", () => {
    mountWith(false);
    expect(screen.getByTestId("folder-maintenance-kb-reindex")).toBeTruthy();
  });
});
