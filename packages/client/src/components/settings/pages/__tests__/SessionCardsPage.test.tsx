/**
 * Session cards page, global + Folder settings scope.
 * Scenarios: 19.13 (AE13), 19.50 (AE50), 19.52 (AE52), 19.53 (AE53), 19.54 (AE54), 19.55 (AE55), 19.56 (AE56).
 * See change: redesign-settings-ux-and-onboarding (tasks 12.2, 16.1).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CardSectionsProvider } from "../../../../lib/state/CardSectionsContext.js";
import { ThemeProvider } from "../../ThemeProvider.js";
import { FolderScopeProvider } from "../folder-scope.js";
import { SessionCardsPage } from "../SessionCardsPage.js";

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
});
afterEach(cleanup);

const REPO = "/work/pi-agent-dashboard";

function mount(prefs: CardSectionPrefs, folder?: { cwd: string; name: string; onSetFolderGroupBy?: (p: string, m: string | null) => void; groupByPrefs?: unknown }, path = "/settings/session-cards") {
  const send = vi.fn();
  const loc = memoryLocation({ path });
  const registry = createSlotRegistry();
  const page = <SessionCardsPage />;
  const body: ReactNode = folder ? <FolderScopeProvider value={folder as never}>{page}</FolderScopeProvider> : page;
  const utils = render(
    <Router hook={loc.hook}>
      <ThemeProvider>
        <PluginContextProvider registry={registry}>
          <CardSectionsProvider value={{ prefs, send, connected: true }}>{body}</CardSectionsProvider>
        </PluginContextProvider>
      </ThemeProvider>
    </Router>,
  );
  return { ...utils, send, loc };
}

describe("Session cards page", () => {
  it("AE13: a global row lists the folders that differ (0 / 1 / 2)", () => {
    const none = mount({ global: {}, folders: {} });
    expect(within(screen.getByTestId("card-row-git")).queryByTestId("settings-differs-chip")).toBeNull();
    none.unmount();

    const one = mount({ global: {}, folders: { "/work/pi-agent-dashboard": { git: false } } });
    const chip = within(screen.getByTestId("card-row-git")).getByTestId("settings-differs-chip");
    expect(chip.textContent).toContain("Differs in 1 folder");
    fireEvent.click(chip);
    const list = screen.getByTestId("settings-differs-list");
    expect(list.textContent).toContain("pi-agent-dashboard");
    expect(list.textContent).toContain("Off");
    expect(within(list).getByRole("button", { name: /Open Folder settings for pi-agent-dashboard/ })).toBeTruthy();
    one.unmount();

    mount({ global: {}, folders: { "/w/a": { git: false }, "/w/b": { git: true } } });
    const chip2 = within(screen.getByTestId("card-row-git")).getByTestId("settings-differs-chip");
    expect(chip2.textContent).toContain("Differs in 2 folders");
    fireEvent.click(chip2);
    const list2 = screen.getByTestId("settings-differs-list");
    expect(list2.textContent).toContain("a");
    expect(list2.textContent).toContain("Off");
    expect(list2.textContent).toContain("On");
  });

  it("AE54: plain labels, immediate write on toggle, no Save bar", () => {
    const { send } = mount({ global: {}, folders: {} });
    expect(screen.getByText("OpenSpec change")).toBeTruthy();
    expect(screen.getByText("Git status")).toBeTruthy();
    expect(screen.getByText("Running processes")).toBeTruthy();
    expect(within(screen.getByTestId("card-sections-settings")).queryByText("OPENSPEC")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Create buttons" }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: "set_card_section_visibility", section: "folder-create", visible: false });
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  it("every visibility row carries a help tip describing what it controls", () => {
    mount({ global: {}, folders: {} });
    const rows = within(screen.getByTestId("card-sections-settings")).getAllByTestId(/^card-row-/);
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) {
      fireEvent.click(within(r).getByTestId("settings-help"));
      expect(within(r).getByTestId("settings-help-tip").textContent?.length ?? 0).toBeGreaterThan(20);
    }
    const tip = (id: string) => within(screen.getByTestId(`card-row-${id}`)).getByTestId("settings-help-tip").textContent;
    expect(tip("spawn")).toContain("Quick buttons to start a session or a worktree.");
    expect(tip("git")).toContain("Branch, pull request");
  });

  it("AE53: Effects are global only; Focus-mode note sits in a collapsed Advanced", () => {
    const g = mount({ global: {}, folders: {} });
    expect(screen.getByText("Animated status colours")).toBeTruthy();
    expect(screen.getByText("Glow on the selected card")).toBeTruthy();
    expect(screen.queryByTestId("cards-focus-note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Advanced/ }));
    expect(screen.getByTestId("cards-focus-note").textContent).toMatch(/Focus mode/);
    g.unmount();
    mount({ global: {}, folders: {} }, { cwd: REPO, name: "pi-agent-dashboard" });
    expect(screen.queryByText("Animated status colours")).toBeNull();
    expect(screen.queryByTestId("cards-group-effects")).toBeNull();
  });

  it("AE50: folder rows mark where a value comes from", () => {
    mount({ global: {}, folders: { "/work/pi-agent-dashboard": { git: false } } }, { cwd: REPO, name: "pi-agent-dashboard" });
    expect(within(screen.getByTestId("card-origin-git")).getByText("Set in this folder")).toBeTruthy();
    expect(within(screen.getByTestId("card-origin-tags")).getByText("Inherited")).toBeTruthy();
    const tags = within(screen.getByTestId("card-row-tags"));
    expect(tags.getByRole("radio", { name: "Global" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  it("AE52: Hide then Global writes sparse overrides; summary + Reset follow", () => {
    const { send } = mount({ global: {}, folders: {} }, { cwd: "/a", name: "a" });
    expect(screen.getByTestId("cards-override-summary").textContent).toContain("Nothing set in this folder.");
    expect((screen.getByTestId("cards-reset") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("radio", { name: "Hide" }));
    expect(send).toHaveBeenLastCalledWith({ type: "set_card_section_visibility", path: "/a", section: "tags", visible: false });
    cleanup();
    const second = mount({ global: {}, folders: { "/a": { tags: false } } }, { cwd: "/a", name: "a" });
    expect(screen.getByTestId("cards-override-summary").textContent).toContain("1 row set in this folder.");
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("radio", { name: "Global" }));
    expect(second.send).toHaveBeenLastCalledWith({ type: "set_card_section_visibility", path: "/a", section: "tags", visible: null });
    fireEvent.click(screen.getByTestId("cards-reset"));
    expect(second.send).toHaveBeenLastCalledWith({ type: "reset_folder_card_sections", path: "/a" });
  });

  it("AE55: live preview of the real folder card follows the rows, is inert and labelled", () => {
    const g = mount({ global: { "folder-git": false }, folders: {} });
    expect(screen.getByTestId("cards-preview-label").textContent).toBe("Global · example data");
    const pv = screen.getByTestId("pv-folder");
    expect(pv.hasAttribute("inert")).toBe(true);
    expect(pv.querySelector('[data-testid="git-branch-btn"]')).toBeNull();
    g.unmount();
    mount({ global: {}, folders: {} });
    expect(screen.getByTestId("pv-folder").querySelector('[data-testid="git-branch-btn"]')).not.toBeNull();
  });

  it("AE55: folder page labels the preview 'As in <folder>'", () => {
    mount({ global: {}, folders: {} }, { cwd: REPO, name: "pi-agent-dashboard" });
    expect(screen.getByTestId("cards-preview-label").textContent).toBe("As in pi-agent-dashboard · example data");
  });

  it("AE56: Group sessions by are radios; explicit persists, Use default removes", () => {
    const onSet = vi.fn();
    const groupByPrefs = { defaultGroupBy: "status", folderGroupBy: {}, collapsedLanes: [] };
    mount({ global: {}, folders: {} }, { cwd: "/repo", name: "repo", onSetFolderGroupBy: onSet, groupByPrefs });
    const row = within(screen.getByTestId("folder-group-by"));
    expect(row.getByRole("radio", { name: "Use default (Status)" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(row.getByRole("radio", { name: "Status" }));
    expect(onSet).toHaveBeenLastCalledWith("/repo", "status");
    fireEvent.click(row.getByRole("radio", { name: "Use default (Status)" }));
    expect(onSet).toHaveBeenLastCalledWith("/repo", null);
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });
});

describe("Session cards page — live preview (#C3)", () => {
  const pv = () => screen.getByTestId("pv-folder");

  it("outlines the hovered or focused row's part, clears on leave, and a toggle alone outlines nothing", () => {
    mount({ global: {}, folders: {} });
    const tags = screen.getByTestId("card-row-tags");
    expect(pv().querySelector('[data-card-part="tags"]')).not.toBeNull();
    expect(pv().getAttribute("data-hl")).toBeNull();
    fireEvent.mouseEnter(tags);
    expect(pv().getAttribute("data-hl")).toBe("tags");
    fireEvent.mouseLeave(tags);
    expect(pv().getAttribute("data-hl")).toBeNull();
    fireEvent.focus(within(tags).getByRole("switch"));
    expect(pv().getAttribute("data-hl")).toBe("tags");
    fireEvent.blur(within(tags).getByRole("switch"));
    expect(pv().getAttribute("data-hl")).toBeNull();
  });

  it("toggling a row off without hovering outlines nothing", () => {
    const { send } = mount({ global: {}, folders: {} });
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("switch"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(pv().getAttribute("data-hl")).toBeNull();
  });

  it("narrow: collapsing 'Live preview' hides the preview and keeps the rows", () => {
    mount({ global: {}, folders: {} });
    const toggle = screen.getByRole("button", { name: /Live preview/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("pv-folder")).toBeNull();
    expect(screen.getByTestId("card-row-tags")).toBeTruthy();
  });

  it("Folder settings: 'Git row' Hide drops the branch and the label names the folder", () => {
    mount({ global: {}, folders: { [REPO]: { "folder-git": false } } }, { cwd: REPO, name: "pi-agent-dashboard" });
    expect(screen.getByTestId("cards-preview-label").textContent).toBe("As in pi-agent-dashboard · example data");
    expect(pv().querySelector('[data-testid="git-branch-btn"]')).toBeNull();
  });

  it("wide: the preview sits beside the rows, narrower than the rows column, with no collapse control", () => {
    (window.matchMedia as unknown as ReturnType<typeof vi.fn>).mockImplementation((q: string) => ({ matches: q.includes("min-width"), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    mount({ global: {}, folders: {} });
    expect(screen.queryByRole("button", { name: /Live preview/ })).toBeNull();
    expect(screen.getByTestId("cards-layout").className).toContain("lg:grid-cols-");
    expect(screen.getByTestId("cards-preview-col")).toBeTruthy();
  });
});

