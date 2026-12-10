/**
 * Folder settings › "Add-on settings": a plugin's `folder-settings-page` claim (rail item with badge, route
 * `/folder/:cwd/settings/addon/:pluginId`, page frame with Save bar, unknown-page state).
 * Test-plan #F7 / #F8 (L1 halves), #E32 (frame). See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { createSlotRegistry, PluginContextProvider, type SlotRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router, useLocation } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { buildFolderSettingsUrl } from "../../lib/nav/route-builders.js";
import { encodeFolderPath } from "../../lib/util/folder-encoding.js";
import { DirectorySettings } from "../DirectorySettings/DirectorySettings.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";

const CWD = "/path/to/project";
const commits = { kb: vi.fn(async () => {}), other: vi.fn(async () => {}) };

function KbPage({ cwd }: { cwd: string }) {
  useSettingsDraftSource({ id: "kb-config", isDirty: true, saveLabel: "Save and reindex", commit: commits.kb, reset: () => {} });
  return <div data-testid="kb-settings-page">{cwd}</div>;
}
function KbBadge() {
  return <span data-testid="kb-badge">37</span>;
}
function OtherDirty() {
  useSettingsDraftSource({ id: "other", isDirty: true, commit: commits.other, reset: () => {} });
  return null;
}
function Both({ cwd }: { cwd: string }) {
  return <><KbPage cwd={cwd} /><OtherDirty /></>;
}

function LocationDisplay() {
  const [loc] = useLocation();
  return <div data-testid="loc">{loc}</div>;
}

let registry: SlotRegistry;
beforeEach(() => {
  commits.kb.mockClear();
  commits.other.mockClear();
  registry = createSlotRegistry();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
  vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, json: () => Promise.resolve({ success: true, data: { local: { extensions: [], skills: [], prompts: [], agents: [] }, global: { extensions: [], skills: [], prompts: [], agents: [] }, packages: [] } }) } as unknown as Response);
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

function claimKb(Component: React.ComponentType<{ cwd: string }> = KbPage) {
  registry.addClaim({ pluginId: "kb", priority: 100, slot: "folder-settings-page", label: "Knowledge base", description: "Markdown this folder's agents search.", Component, BadgeComponent: KbBadge });
}

function renderAt(page: string, sub?: string) {
  const path = buildFolderSettingsUrl(CWD, page, sub);
  const { hook } = memoryLocation({ path, record: true });
  return render(
    <Router hook={hook}>
      <ThemeProvider>
        <PluginContextProvider registry={registry}>
          <DirectorySettings cwd={CWD} page={page} sub={sub ?? null} onBack={vi.fn()} />
          <LocationDisplay />
        </PluginContextProvider>
      </ThemeProvider>
    </Router>,
  );
}

describe("Folder settings — Add-on settings group (F7)", () => {
  it("lists the five core pages, then Add-on settings › Knowledge base with the badge", () => {
    claimKb();
    renderAt("add-ons");
    const nav = screen.getByTestId("directory-settings-nav");
    const labels = Array.from(nav.querySelectorAll("button")).map((b) => (b.textContent ?? "").replace(/37$/, ""));
    expect(labels).toEqual(["Add-ons", "Library", "Session cards", "Agent instructions", "Folder access", "Knowledge base"]);
    const group = screen.getByTestId("folder-settings-addon-group");
    expect(group.getAttribute("aria-label")).toBe("Add-on settings");
    expect(group.querySelector("[data-testid=kb-badge]")?.textContent).toBe("37");
  });

  it("no claims → no group", () => {
    renderAt("add-ons");
    expect(screen.queryByTestId("folder-settings-addon-group")).toBeNull();
    expect(screen.queryByText("Add-on settings")).toBeNull();
  });

  it("clicking the item routes to /settings/addon/kb", () => {
    claimKb();
    renderAt("add-ons");
    fireEvent.click(screen.getByTestId("folder-settings-addon-kb"));
    expect(screen.getByTestId("loc").textContent).toBe(`/folder/${encodeFolderPath(CWD)}/settings/addon/kb`);
  });

  it("the page renders under the claim's header with { cwd } and the item is current", () => {
    claimKb();
    renderAt("addon", "kb");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Knowledge base");
    expect(screen.getByText("Markdown this folder's agents search.")).toBeTruthy();
    expect(screen.getByTestId("kb-settings-page").textContent).toBe(CWD);
    expect(screen.getByTestId("folder-settings-addon-kb").getAttribute("aria-current")).toBe("page");
  });
});

describe("Folder settings — unknown add-on page (F8)", () => {
  it("shows the unavailable text with a link to the first folder page", () => {
    claimKb();
    renderAt("addon", "nope");
    expect(screen.getByTestId("folder-addon-unavailable").textContent).toContain("This page isn't available for this folder");
    expect(screen.getByTestId("folder-addon-unavailable-link").getAttribute("href")).toBe(`/folder/${encodeFolderPath(CWD)}/settings/add-ons`);
  });
});

describe("Folder settings — add-on page frame Save bar", () => {
  it("a lone dirty source with saveLabel reads 'Save and reindex' and Save commits it", async () => {
    claimKb();
    renderAt("addon", "kb");
    const btn = await screen.findByTestId("save-btn");
    expect(btn.textContent).toBe("Save and reindex");
    fireEvent.click(btn);
    await waitFor(() => expect(commits.kb).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId("settings-save-bar").getAttribute("data-state")).toBe("dirty"));
  });

  it("a second dirty source makes the label plain 'Save' and Save commits both", async () => {
    claimKb(Both);
    renderAt("addon", "kb");
    const btn = await screen.findByTestId("save-btn");
    expect(btn.textContent).toBe("Save");
    fireEvent.click(btn);
    await waitFor(() => {
      expect(commits.kb).toHaveBeenCalledTimes(1);
      expect(commits.other).toHaveBeenCalledTimes(1);
    });
  });

  it("a failing commit shows its message and keeps the draft (Retry)", async () => {
    commits.kb.mockRejectedValueOnce(new Error("invalid glob"));
    claimKb();
    renderAt("addon", "kb");
    fireEvent.click(await screen.findByTestId("save-btn"));
    expect((await screen.findByTestId("settings-save-error")).textContent).toContain("invalid glob");
    expect(screen.getByTestId("save-retry-btn")).toBeTruthy();
  });

  it("B3: switching to another folder's add-on page drops the previous folder's draft (frame and claim remount)", async () => {
    // A claim whose draft lives in component state, committing to the cwd it was rendered for.
    const committed: string[] = [];
    function StatefulKb({ cwd }: { cwd: string }) {
      const [dirty, setDirty] = useState(false);
      useSettingsDraftSource({ id: "kb-config", isDirty: dirty, saveLabel: "Save and reindex", commit: async () => { committed.push(cwd); }, reset: () => setDirty(false) });
      return <button type="button" data-testid="make-dirty" onClick={() => setDirty(true)}>{cwd}</button>;
    }
    claimKb(StatefulKb);
    const A = "/path/to/a";
    const B = "/path/to/b";
    const { hook } = memoryLocation({ path: buildFolderSettingsUrl(A, "addon", "kb"), record: true });
    const tree = (cwd: string) => (
      <Router hook={hook}>
        <ThemeProvider>
          <PluginContextProvider registry={registry}>
            <DirectorySettings cwd={cwd} page="addon" sub="kb" onBack={vi.fn()} />
          </PluginContextProvider>
        </ThemeProvider>
      </Router>
    );
    const view = render(tree(A));
    fireEvent.click(await screen.findByTestId("make-dirty"));
    await waitFor(() => expect(screen.getByTestId("settings-save-bar").getAttribute("data-state")).toBe("dirty"));

    view.rerender(tree(B));
    await waitFor(() => expect(screen.getByTestId("make-dirty").textContent).toBe(B));
    expect(screen.queryByTestId("save-btn")).toBeNull(); // clean: the Save bar offers nothing to commit
    expect(committed).toEqual([]);
  });
});
