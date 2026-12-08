/**
 * `useShellToast` (no-op without a host) and the `folder-settings-page` slot consumers.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PluginContextProvider, useCurrentPluginId, useShellToast } from "../plugin-context.js";
import { usePluginSettingsPageId, useSettingsDraftSource } from "../settings-draft-context.js";
import { FolderSettingsPageBadgeSlot, FolderSettingsPageSlot, useFolderSettingsPages } from "../slot-consumers.js";
import { createSlotRegistry } from "../slot-registry.js";

afterEach(cleanup);

function Caller({ onReady }: { onReady: (fn: ReturnType<typeof useShellToast>) => void }): null {
  onReady(useShellToast());
  return null;
}

describe("useShellToast", () => {
  it("is a no-op that never throws without a host tray, and outside a provider", () => {
    let fn!: ReturnType<typeof useShellToast>;
    render(<PluginContextProvider><Caller onReady={(f) => { fn = f; }} /></PluginContextProvider>);
    expect(() => fn({ text: "hi" })).not.toThrow();
    render(<Caller onReady={(f) => { fn = f; }} />);
    expect(() => fn({ text: "hi", variant: "success", noAutoDismiss: true, action: { label: "Open", onClick: () => {} } })).not.toThrow();
  });

  it("calls the host implementation with the message", () => {
    const showToast = vi.fn();
    let fn!: ReturnType<typeof useShellToast>;
    render(<PluginContextProvider showToast={showToast}><Caller onReady={(f) => { fn = f; }} /></PluginContextProvider>);
    const onClick = vi.fn();
    fn({ text: 'Started "KB: resolve 36 stale rows"', variant: "success", noAutoDismiss: true, action: { label: "Open", onClick } });
    expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ text: 'Started "KB: resolve 36 stale rows"', noAutoDismiss: true }));
  });
});

function Page({ cwd }: { cwd: string }) {
  const id = useCurrentPluginId();
  useSettingsDraftSource({ id: "p", isDirty: false, commit: async () => {}, reset: () => {} });
  return <div data-testid="page">{`${id}:${cwd}:${usePluginSettingsPageId()}`}</div>;
}
function Badge({ cwd }: { cwd: string }) {
  return <span data-testid="badge">{cwd}</span>;
}

function setup(children: (registry: ReturnType<typeof createSlotRegistry>) => ReactNode) {
  const registry = createSlotRegistry();
  registry.addClaim({ pluginId: "kb", priority: 100, slot: "folder-settings-page", label: "Knowledge base", Component: Page, BadgeComponent: Badge });
  registry.addClaim({ pluginId: "alpha", priority: 100, slot: "folder-settings-page", label: "Alpha", Component: Page });
  return render(<PluginContextProvider registry={registry}>{children(registry)}</PluginContextProvider>);
}

describe("folder-settings-page slot consumers", () => {
  it("FolderSettingsPageSlot renders the claim's component with { cwd } and the plugin context", () => {
    setup(() => <FolderSettingsPageSlot pluginId="kb" cwd="/Users/robson/Project/pi-agent-dashboard" />);
    expect(screen.getByTestId("page").textContent).toBe("kb:/Users/robson/Project/pi-agent-dashboard:null");
  });

  it("renders nothing for a plugin without a claim", () => {
    setup(() => <FolderSettingsPageSlot pluginId="nope" cwd="/x" />);
    expect(screen.queryByTestId("page")).toBeNull();
  });

  it("badge slot renders badgeComponent with { cwd }; null when absent", () => {
    setup(() => (
      <>
        <FolderSettingsPageBadgeSlot pluginId="kb" cwd="/x" />
        <FolderSettingsPageBadgeSlot pluginId="alpha" cwd="/x" />
      </>
    ));
    expect(screen.getAllByTestId("badge")).toHaveLength(1);
    expect(screen.getByTestId("badge").textContent).toBe("/x");
  });

  it("useFolderSettingsPages lists enabled claims A–Z by label", () => {
    let labels: string[] = [];
    function Probe() {
      labels = useFolderSettingsPages().map((c) => c.label ?? "");
      return null;
    }
    const { rerender } = setup(() => <Probe />);
    expect(labels).toEqual(["Alpha", "Knowledge base"]);
    rerender(<PluginContextProvider><Probe /></PluginContextProvider>);
    expect(labels).toEqual([]);
  });
});
