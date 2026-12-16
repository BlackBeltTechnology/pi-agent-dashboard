/**
 * Session cards page, global + Folder settings scope.
 * Scenarios: 19.13 (AE13), 19.50 (AE50), 19.52 (AE52), 19.53 (AE53), 19.54 (AE54), 19.55 (AE55), 19.56 (AE56).
 * See change: redesign-settings-ux-and-onboarding (tasks 12.2, 16.1).
 */
import { createSlotRegistry, PluginContextProvider, SettingsDraftProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { builtinProfileFor, type CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CardSectionsProvider } from "../../../../lib/state/CardSectionsContext.js";
import { ThemeProvider } from "../../ThemeProvider.js";
import { FolderScopeProvider } from "../folder-scope.js";
import { SessionCardsDraftProvider } from "../SessionCardsDraftProvider.js";
import { CARDS_MEDIUM_PX, CARDS_WIDE_PX, SessionCardsPage } from "../SessionCardsPage.js";

// Width-driven layout: the page reads its own width (getBoundingClientRect) and observes it (ResizeObserver).
let pageWidth = 700;
let scrollerHeight = 650;
let observers: Array<{ cb: ResizeObserverCallback; targets: Element[] }> = [];
const realRO = window.ResizeObserver;
const realRect = Element.prototype.getBoundingClientRect;
const realClientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
beforeEach(() => {
  pageWidth = 700;
  scrollerHeight = 650;
  observers = [];
  window.ResizeObserver = class {
    rec = { cb: undefined as unknown as ResizeObserverCallback, targets: [] as Element[] };
    constructor(cb: ResizeObserverCallback) {
      this.rec.cb = cb;
      observers.push(this.rec);
    }
    observe(t: Element) { this.rec.targets.push(t); }
    unobserve() {}
    disconnect() { this.rec.targets = []; }
  } as unknown as typeof ResizeObserver;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const w = (this as HTMLElement).dataset?.testid === "cards-page" ? pageWidth : 0;
    return { width: w, height: 0, top: 0, left: 0, right: w, bottom: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
  };
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get() { return (this as HTMLElement).classList.contains("settings-scroll") ? scrollerHeight : 0; } });
});
afterEach(() => {
  cleanup();
  window.ResizeObserver = realRO;
  Element.prototype.getBoundingClientRect = realRect;
  if (realClientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", realClientHeight);
  else delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
});
/** Deliver a ResizeObserver entry for the page (width) or its scroller (height). */
function resizeTo(target: "page" | "scroller", value: number) {
  if (target === "page") pageWidth = value;
  else scrollerHeight = value;
  act(() => {
    for (const o of observers) for (const t of o.targets) {
      const isPage = (t as HTMLElement).dataset?.testid === "cards-page";
      if (isPage === (target === "page")) o.cb([{ target: t, contentRect: { width: pageWidth } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
    }
  });
}

const REPO = "/work/pi-agent-dashboard";

type Folder = { cwd: string; name: string; onSetFolderGroupBy?: (p: string, m: string | null) => void; groupByPrefs?: unknown };
type MountOpts = { noScroller?: boolean; registry?: ReturnType<typeof createSlotRegistry>; pluginNames?: Record<string, string>; canWrite?: boolean; folderListMode?: "classic" | "accordion" };
type Source = { id: string; page?: string; isDirty: boolean; commit: () => Promise<void>; reset: () => void };

/** Fake Settings Save-bar registry: records every registered draft source by id. */
function makeRegistry() {
  const sources = new Map<string, Source>();
  const registry = {
    upsert: (id: string, s: Omit<Source, "id">) => void sources.set(id, { id, ...s }),
    remove: (id: string) => void sources.delete(id),
  };
  return { registry, sources };
}

/** Global page = inside the Settings panel's draft provider; Folder settings = no provider (instant writes). */
function mount(prefs: CardSectionPrefs, folder?: Folder, path = "/settings/session-cards", opts: MountOpts = {}) {
  const send = vi.fn();
  const loc = memoryLocation({ path, record: true });
  const slots = opts.registry ?? createSlotRegistry();
  const { registry: draftRegistry, sources } = makeRegistry();
  const tree = (p: CardSectionPrefs) => {
    const page = <SessionCardsPage />;
    const body: ReactNode = folder ? <FolderScopeProvider value={folder as never}>{page}</FolderScopeProvider> : <SessionCardsDraftProvider>{page}</SessionCardsDraftProvider>;
    return (
      <Router hook={loc.hook} searchHook={loc.searchHook}>
        <ThemeProvider>
          <PluginContextProvider registry={slots}>
            <SettingsDraftProvider registry={draftRegistry}>
              <CardSectionsProvider value={{ prefs: p, send: opts.canWrite === false ? undefined : send, connected: true, pluginNames: opts.pluginNames, folderListMode: opts.folderListMode }}>{body}</CardSectionsProvider>
            </SettingsDraftProvider>
          </PluginContextProvider>
        </ThemeProvider>
      </Router>
    );
  };
  const utils = render(tree(prefs), { container: document.body.appendChild(Object.assign(document.createElement("div"), { className: opts.noScroller ? "" : "settings-scroll" })) });
  /** Deliver a new `card_sections_updated` snapshot. */
  const setPrefs = (next: CardSectionPrefs) => utils.rerender(tree(next));
  return { ...utils, send, loc, setPrefs, sources };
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

  it("AE54: plain labels, a toggle buffers into the draft and is written on Save (settings-fixes-r2)", () => {
    const { send, sources } = mount({ global: {}, folders: {} });
    expect(screen.getByText("OpenSpec change")).toBeTruthy();
    expect(screen.getByText("Git status")).toBeTruthy();
    expect(screen.getByText("Running processes")).toBeTruthy();
    expect(within(screen.getByTestId("card-sections-settings")).queryByText("OPENSPEC")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Create buttons" }));
    expect(send).not.toHaveBeenCalled();
    expect(sources.get("session-cards-normal")?.isDirty).toBe(true);
    commitOf(sources, "session-cards-normal");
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

  it("AE53: Effects are global only (the Focus note left Advanced: see Focus notice tests)", () => {
    const g = mount({ global: {}, folders: {} });
    expect(screen.getByText("Animated status colours")).toBeTruthy();
    expect(screen.getByText("Glow on the selected card")).toBeTruthy();
    g.unmount();
    mount({ global: {}, folders: {} }, { cwd: REPO, name: "pi-agent-dashboard" });
    expect(screen.queryByText("Animated status colours")).toBeNull();
    expect(screen.queryByTestId("cards-group-effects")).toBeNull();
  });

  it("AE50: folder rows mark where a value comes from", () => {
    mount({ global: {}, folders: { "/work/pi-agent-dashboard": { git: false } } }, { cwd: REPO, name: "pi-agent-dashboard" });
    expect(within(screen.getByTestId("card-origin-git")).getByText("Overridden")).toBeTruthy();
    expect(within(screen.getByTestId("card-origin-tags")).getByText("Inherited")).toBeTruthy();
    const tags = within(screen.getByTestId("card-row-tags"));
    expect(tags.queryByRole("button", { name: "Use global" })).toBeNull(); // Global segment → inherited: no "Use global"
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  it("AE52: Hide then Global writes sparse overrides; summary + Reset follow", () => {
    const { send } = mount({ global: {}, folders: {} }, { cwd: "/a", name: "a" });
    expect(screen.getByTestId("cards-override-summary").textContent).toContain("Nothing set in this folder.");
    expect((screen.getByTestId("cards-reset") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("switch", { name: "Tags" })); // Hide → switch off
    expect(send).toHaveBeenLastCalledWith({ type: "set_card_section_visibility", path: "/a", section: "tags", visible: false });
    cleanup();
    const second = mount({ global: {}, folders: { "/a": { tags: false } } }, { cwd: "/a", name: "a" });
    expect(screen.getByTestId("cards-override-summary").textContent).toContain("1 row set in this folder.");
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("button", { name: "Use global" })); // Global → Use global
    expect(second.send).toHaveBeenLastCalledWith({ type: "set_card_section_visibility", path: "/a", section: "tags", visible: null });
    fireEvent.click(screen.getByTestId("cards-reset"));
    fireEvent.click(screen.getByTestId("settings-confirm-dialog-confirm"));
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
    fireEvent.pointerEnter(tags);
    expect(pv().getAttribute("data-hl")).toBe("tags");
    fireEvent.pointerLeave(tags);
    expect(pv().getAttribute("data-hl")).toBeNull();
    fireEvent.focus(within(tags).getByRole("switch"));
    expect(pv().getAttribute("data-hl")).toBe("tags");
    fireEvent.blur(within(tags).getByRole("switch"));
    expect(pv().getAttribute("data-hl")).toBeNull();
  });

  it("toggling a row off without hovering outlines nothing", () => {
    const { sources } = mount({ global: {}, folders: {} });
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("switch"));
    expect(sources.get("session-cards-normal")?.isDirty).toBe(true);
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

  it("E1/E2: collapsible below 780px, beside the rows from 780px", () => {
    pageWidth = 779;
    const a = mount({ global: {}, folders: {} });
    expect(screen.getByRole("button", { name: /Live preview/ }).getAttribute("aria-expanded")).toBe("true");
    a.unmount();
    pageWidth = 780;
    mount({ global: {}, folders: {} });
    expect(screen.queryByRole("button", { name: /Live preview/ })).toBeNull();
    expect(screen.getByTestId("cards-preview-col")).toBeTruthy();
  });

  it("E3: container-tier literal classes, no lg: on the layout", () => {
    mount({ global: {}, folders: {} });
    const layout = screen.getByTestId("cards-layout").className;
    expect(layout).toContain(`@[${CARDS_MEDIUM_PX}px]:grid`);
    expect(layout).toContain("@[780px]:grid-cols-[minmax(0,1fr)_372px]");
    expect(layout).toContain(`@[${CARDS_WIDE_PX}px]:grid-cols-[minmax(0,1fr)_480px]`);
    const page = screen.getByTestId("cards-page").className;
    expect(page).toContain("@container");
    expect(page).toContain("w-full");
    expect(layout).not.toContain("lg:");
    expect(screen.getByTestId("cards-preview-col").className).not.toContain("lg:");
  });

  it("E4: a 0px observer report does not flip the layout", () => {
    mount({ global: {}, folders: {} });
    resizeTo("page", 0);
    expect(screen.getByRole("button", { name: /Live preview/ })).toBeTruthy();
  });

  it("E5: --cards-scroll-h follows the settings-scroll height", () => {
    mount({ global: {}, folders: {} });
    expect(screen.getByTestId("cards-page").style.getPropertyValue("--cards-scroll-h")).toBe("650px");
    resizeTo("scroller", 500);
    expect(screen.getByTestId("cards-page").style.getPropertyValue("--cards-scroll-h")).toBe("500px");
  });

  it("X1: no .settings-scroll ancestor sets 70dvh and does not throw", () => {
    pageWidth = 1100;
    mount({ global: {}, folders: {} }, undefined, "/settings/session-cards", { noScroller: true });
    expect(screen.getByTestId("cards-page").style.getPropertyValue("--cards-scroll-h")).toBe("70dvh");
    expect(screen.getByTestId("cards-preview-col").className).toContain("@[780px]:max-h-[var(--cards-scroll-h)]");
  });

  it("F2: the first committed render already agrees with the measured width", () => {
    pageWidth = 1100;
    mount({ global: {}, folders: {} });
    expect(screen.queryByRole("button", { name: /Live preview/ })).toBeNull();
  });

  it("F1: widening then narrowing restores the collapsed choice", async () => {
    mount({ global: {}, folders: {} });
    fireEvent.click(screen.getByRole("button", { name: /Live preview/ }));
    expect(screen.getByRole("button", { name: /Live preview/ }).getAttribute("aria-expanded")).toBe("false");
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { f(0); return 0; });
    resizeTo("page", 900);
    expect(screen.queryByRole("button", { name: /Live preview/ })).toBeNull();
    resizeTo("page", 700);
    expect(screen.getByRole("button", { name: /Live preview/ }).getAttribute("aria-expanded")).toBe("false");
    vi.unstubAllGlobals();
  });
});


describe("Session cards page — outline targets and stuck outline (settings-fixes-r2 group 2)", () => {
  const pv = () => screen.getByTestId("pv-folder");

  // test-plan #F1
  it("F1: the Setup banner row outlines the setup banner / chip, leaving clears it", () => {
    mount({ global: {}, folders: {} });
    const row = screen.getByTestId("card-row-folder-banner");
    expect(pv().querySelector('[data-card-part="folder-banner"]')).not.toBeNull();
    fireEvent.pointerEnter(row);
    expect(pv().getAttribute("data-hl")).toBe("folder-banner");
    fireEvent.pointerLeave(row);
    expect(pv().getAttribute("data-hl")).toBeNull();
  });

  // test-plan #F2
  it("F2: a plugin pill row outlines that pill's cell", () => {
    const registry = createSlotRegistry();
    registry.addClaim({ pluginId: "automation", priority: 100, slot: "sidebar-folder-section" as never, Component: () => <span data-testid="auto-pill">pill</span> });
    mount({ global: {}, folders: {} }, undefined, "/settings/session-cards", { registry, pluginNames: { automation: "Automations" } });
    const row = screen.getByTestId("card-row-pill-automation");
    expect(within(row).getByText("Automations pill")).toBeTruthy();
    const cell = pv().querySelector('[data-card-part="pill-automation"]');
    expect(cell).not.toBeNull();
    expect(cell?.querySelector('[data-testid="auto-pill"]')).not.toBeNull();
    fireEvent.pointerEnter(row);
    expect(pv().getAttribute("data-hl")).toBe("pill-automation");
  });

  // test-plan #F3 — repro of the stuck outline (real pointer + focus order, snapshot re-render in between)
  it("F3: after a toggle, hovering another row outlines that row; leaving pointer and focus clears it", async () => {
    const user = userEvent.setup();
    const { setPrefs } = mount({ global: {}, folders: {} });
    const gitSwitch = within(screen.getByTestId("card-row-git")).getByRole("switch");
    await user.click(gitSwitch); // pointer is over Git, focus lands on its switch
    setPrefs({ global: { git: false }, folders: {} }); // the server's confirming snapshot
    expect(pv().getAttribute("data-hl")).toBe("git");
    const tags = screen.getByTestId("card-row-tags");
    await user.hover(tags);
    expect(pv().getAttribute("data-hl")).toBe("tags");
    await user.unhover(tags);
    act(() => gitSwitch.blur());
    expect(pv().getAttribute("data-hl")).toBeNull();
  });

  // test-plan #F3 (root cause): outline = hovered ?? focused, and the focused row is resynced from the real
  // DOM focus after every snapshot (a focus that left without a blur reaching the row must not stick).
  it("F3: hover wins over focus, falls back to the focused row, and a lost blur clears on the next snapshot", () => {
    const { setPrefs } = mount({ global: {}, folders: {} });
    const gitSwitch = within(screen.getByTestId("card-row-git")).getByRole("switch");
    const tags = screen.getByTestId("card-row-tags");
    fireEvent.focus(gitSwitch);
    expect(pv().getAttribute("data-hl")).toBe("git");
    fireEvent.pointerEnter(tags);
    expect(pv().getAttribute("data-hl")).toBe("tags");
    fireEvent.pointerLeave(tags);
    expect(pv().getAttribute("data-hl")).toBe("git");
    // The synthetic focus above never moved real focus: the next snapshot resyncs and drops the stale row.
    setPrefs({ global: { git: false }, folders: {} });
    expect(pv().getAttribute("data-hl")).toBeNull();
  });
});

const tab = (name: string) => screen.getByRole("tab", { name });
const selectedTab = () => screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
const switchOf = (testId: string) => within(screen.getByTestId(testId)).getByRole("switch") as HTMLButtonElement;
/** Run a source's commit without awaiting the (pending) server confirmation. */
const commitOf = (sources: Map<string, Source>, id: string) => void sources.get(id)?.commit().catch(() => {});

describe("Session cards page — tabs and the Normal draft (settings-fixes-r2 group 3)", () => {
  // test-plan #E5
  it("E5: the URL `view` picks the tab (absent / focus / bogus); Folder settings shows no tabs", () => {
    for (const [path, expected] of [["/settings/session-cards", "Normal"], ["/settings/session-cards?view=focus", "Focus mode"], ["/settings/session-cards?view=bogus", "Normal"]] as const) {
      const m = mount({ global: {}, folders: {} }, undefined, path);
      expect(selectedTab()).toBe(expected);
      m.unmount();
    }
    mount({ global: {}, folders: {} }, { cwd: "/a", name: "a" }, "/folder/a/settings/session-cards?view=focus");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
  });

  // test-plan #F4
  it("F4: the selected tab follows every URL change", () => {
    const { loc } = mount({ global: {}, folders: {} });
    expect(selectedTab()).toBe("Normal");
    act(() => loc.navigate("/settings/session-cards?view=focus"));
    expect(selectedTab()).toBe("Focus mode");
    act(() => loc.navigate("/settings/session-cards"));
    expect(selectedTab()).toBe("Normal");
    fireEvent.click(tab("Focus mode"));
    expect(loc.history?.at(-1)).toBe("/settings/session-cards?view=focus");
    expect(selectedTab()).toBe("Focus mode");
  });

  // test-plan #E6
  it("E6: a switch drafts the stored-semantics value (null / true when the draft parent is off / false)", () => {
    const plain = mount({ global: { tags: false }, folders: {} });
    fireEvent.click(switchOf("card-row-tags"));
    commitOf(plain.sources, "session-cards-normal");
    expect(plain.send).toHaveBeenLastCalledWith({ type: "set_card_section_visibility", section: "tags", visible: null });
    plain.unmount();

    const child = mount({ global: { "openspec-badge": false }, folders: {} });
    fireEvent.click(switchOf("card-row-openspec-badge"));
    commitOf(child.sources, "session-cards-normal");
    expect(child.send).toHaveBeenLastCalledWith({ type: "set_card_section_visibility", section: "openspec-badge", visible: null });
    child.unmount();

    const parentOff = mount({ global: { "openspec-badge": false }, folders: {} });
    fireEvent.click(switchOf("card-row-openspec")); // drafted parent OFF
    fireEvent.click(switchOf("card-row-openspec-badge")); // ON now needs an explicit true
    commitOf(parentOff.sources, "session-cards-normal");
    expect(parentOff.send).toHaveBeenCalledWith({ type: "set_card_section_visibility", section: "openspec", visible: false });
    expect(parentOff.send).toHaveBeenCalledWith({ type: "set_card_section_visibility", section: "openspec-badge", visible: true });
    parentOff.unmount();

    const off = mount({ global: {}, folders: {} });
    fireEvent.click(switchOf("card-row-tags"));
    commitOf(off.sources, "session-cards-normal");
    expect(off.send).toHaveBeenLastCalledWith({ type: "set_card_section_visibility", section: "tags", visible: false });
  });

  it("unmount drops pending confirmation waiters: no rejection after the 5 s timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const m = mount({ global: {}, folders: {} });
      fireEvent.click(switchOf("card-row-tags"));
      let rejected = false;
      void m.sources.get("session-cards-normal")?.commit().catch(() => { rejected = true; });
      m.unmount();
      await vi.advanceTimersByTimeAsync(6000);
      expect(rejected).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  // test-plan #E7
  it("E7: switching back to the stored value removes the draft entry", () => {
    const { sources, send } = mount({ global: { tags: true }, folders: {} });
    expect(sources.get("session-cards-normal")?.isDirty).toBe(false);
    fireEvent.click(switchOf("card-row-tags"));
    expect(sources.get("session-cards-normal")?.isDirty).toBe(true);
    fireEvent.click(switchOf("card-row-tags"));
    expect(sources.get("session-cards-normal")?.isDirty).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  // test-plan #F5
  it("F5: a remote change reaches untouched rows; a drafted row keeps its edit", () => {
    const { setPrefs } = mount({ global: {}, folders: {} });
    fireEvent.click(switchOf("card-row-git"));
    expect(switchOf("card-row-git").getAttribute("aria-checked")).toBe("false");
    setPrefs({ global: { tags: false }, folders: {} });
    expect(switchOf("card-row-tags").getAttribute("aria-checked")).toBe("false");
    expect(switchOf("card-row-git").getAttribute("aria-checked")).toBe("false");
  });

  // test-plan #E8
  it("E8: the Normal preview ignores Focus (git part shown)", () => {
    mount({ global: {}, folders: {}, focus: { enabled: true } });
    expect(screen.getByTestId("pv-folder").querySelector('[data-testid="session-card-git-row"]')).not.toBeNull();
  });

  // test-plan #E9
  it("E9: an unsaved effect switch changes only the preview root, not <html>", () => {
    const before = document.documentElement.getAttribute("data-fx-status");
    mount({ global: {}, folders: {} });
    expect(screen.getByTestId("pv-folder").getAttribute("data-fx-status")).toBe("on");
    fireEvent.click(switchOf("card-row-fx-status-animation"));
    expect(screen.getByTestId("pv-folder").getAttribute("data-fx-status")).toBe("off");
    expect(document.documentElement.getAttribute("data-fx-status")).toBe(before);
  });

  // test-plan #E10
  it("E10: Folder settings keeps instant apply and ignores ?view", () => {
    const { send } = mount({ global: {}, folders: {} }, { cwd: "/a", name: "a" }, "/folder/a/settings/session-cards?view=focus");
    fireEvent.click(within(screen.getByTestId("card-row-folder-git")).getByRole("switch")); // Hide → switch off
    expect(send).toHaveBeenCalledWith({ type: "set_card_section_visibility", path: "/a", section: "folder-git", visible: false });
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
  });

  // test-plan #E79–#E82 (design D19)
  const FOLDER = { cwd: "/a", name: "a" };
  it("E79: folder rows are switches showing the effective value, Inherited / Overridden + Use global", () => {
    mount({ global: { git: false }, folders: { "/a": { git: true } } }, FOLDER);
    const rows = within(screen.getByTestId("card-sections-settings"));
    expect(rows.queryAllByRole("radio")).toHaveLength(0);
    const tags = within(screen.getByTestId("card-row-tags"));
    expect(tags.getByRole("switch", { name: "Tags" }).getAttribute("aria-checked")).toBe("true");
    expect(within(screen.getByTestId("card-origin-tags")).getByText("Inherited")).toBeTruthy();
    expect(tags.queryByRole("button", { name: "Use global" })).toBeNull();
    const git = within(screen.getByTestId("card-row-git"));
    expect(git.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(within(screen.getByTestId("card-origin-git")).getByText("Overridden")).toBeTruthy();
    expect(git.getByRole("button", { name: "Use global" })).toBeTruthy();
  });

  it("E80: flipping a folder switch writes the override at once", () => {
    const { send } = mount({ global: {}, folders: {} }, FOLDER);
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("switch", { name: "Tags" }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: "set_card_section_visibility", path: "/a", section: "tags", visible: false });
    expect(screen.queryByTestId("settings-save-bar")).toBeNull();
  });

  it("E81: Use global clears that row's override", () => {
    const { send } = mount({ global: {}, folders: { "/a": { tags: false } } }, FOLDER);
    fireEvent.click(within(screen.getByTestId("card-row-tags")).getByRole("button", { name: "Use global" }));
    expect(send).toHaveBeenCalledWith({ type: "set_card_section_visibility", path: "/a", section: "tags", visible: null });
  });

  it("E82: Reset all to global is disabled with none, asks with the count, Cancel sends nothing", () => {
    const none = mount({ global: {}, folders: {} }, FOLDER);
    expect((screen.getByTestId("cards-reset") as HTMLButtonElement).disabled).toBe(true);
    none.unmount();
    const { send } = mount({ global: {}, folders: { "/a": { tags: false, git: false } } }, FOLDER);
    fireEvent.click(screen.getByRole("button", { name: "Reset all to global" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("Reset 2 rows to global?");
    fireEvent.click(screen.getByTestId("settings-confirm-dialog-cancel"));
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset all to global" }));
    fireEvent.click(screen.getByTestId("settings-confirm-dialog-confirm"));
    expect(send).toHaveBeenCalledWith({ type: "reset_folder_card_sections", path: "/a" });
  });

  // test-plan #E11
  it("E11: without a write path every row switch is disabled on both tabs", () => {
    mount({ global: {}, folders: {} }, undefined, "/settings/session-cards", { canWrite: false });
    const disabled = () => screen.getAllByRole("switch").every((s) => (s as HTMLButtonElement).disabled);
    expect(screen.getAllByRole("switch").length).toBeGreaterThan(5);
    expect(disabled()).toBe(true);
  });
});


/** A registry whose plugins claim a STATUS badge ("goal", "automation") and a folder pill ("automation"). */
function pluginRegistry() {
  const registry = createSlotRegistry();
  const claim = (slot: string, pluginId: string) =>
    registry.addClaim({ pluginId, priority: 100, slot: slot as never, Component: () => <span>{pluginId}</span> });
  claim("session-card-badge", "goal");
  claim("session-card-badge", "automation");
  claim("sidebar-folder-section", "automation");
  return registry;
}
const FOCUS = "/settings/session-cards?view=focus";
const radio = (testId: string, name: string) => within(screen.getByTestId(testId)).getByRole("radio", { name }) as HTMLButtonElement;
const reads = (testId: string) => {
  const sw = within(screen.getByTestId(testId)).queryByRole("switch");
  if (sw) return sw.getAttribute("aria-checked") === "true" ? "Show" : "Hide"; // on = Show, off = Hide
  return within(screen.getByTestId(testId)).getAllByRole("radio").find((r) => r.getAttribute("aria-checked") === "true")?.textContent;
};
const sentProfile = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map((c) => c[0]).filter((m) => m.type === "set_focus_profile");
const focusOpts = (over: MountOpts = {}): MountOpts => ({ registry: pluginRegistry(), ...over });

describe("Session cards page — Focus mode tab (settings-fixes-r2 group 4)", () => {
  // test-plan #E13
  it("E13: no stored profile: built-in values pre-fill, unset ids follow Normal, list mode Accordion, no Not set", () => {
    mount({ global: {}, folders: {} }, undefined, FOCUS, focusOpts());
    for (const id of ["git", "folder-banner", "pill-automation"]) expect(reads(`focus-row-${id}`)).toBe("Hide");
    expect(reads("focus-row-process")).toBe("Show");
    expect(within(screen.getByTestId("focus-row-process")).getByTestId("focus-follows-process")).toBeTruthy();
    expect(within(screen.getByTestId("focus-row-git")).queryByTestId("focus-follows-git")).toBeNull();
    expect(reads("focus-row-folderListMode")).toBe("Accordion");
    expect(screen.queryByRole("radio", { name: "Not set" })).toBeNull();
    expect(within(screen.getByTestId("focus-row-git")).getByRole("switch")).toBeTruthy(); // same switch as Normal; no Show/Hide radios
    expect(within(screen.getByTestId("focus-row-git")).queryByRole("radio")).toBeNull();
  });

  // test-plan #E14
  it("E14: the first edit copies the built-in profile and adds the change", () => {
    const { send, sources } = mount({ global: {}, folders: {} }, undefined, FOCUS, focusOpts());
    fireEvent.click(switchOf("focus-row-badge-goal"));
    commitOf(sources, "session-cards-focus");
    const [{ profile }] = sentProfile(send);
    expect(profile.folderListMode).toBe("accordion");
    expect("process" in profile.sections).toBe(false);
    expect(profile.sections["badge-goal"]).toBe(true);
    expect(profile.sections).toEqual({ ...builtinProfileFor(Object.keys(profile.sections)).sections, "badge-goal": true });
  });

  // test-plan #E15
  it("E15: a stored sparse profile gains only the edited row (no list mode key)", () => {
    const { send, sources } = mount({ global: { "badge-automation": false }, folders: {}, focus: { enabled: true, profile: { sections: { git: false } } } }, undefined, FOCUS, focusOpts());
    fireEvent.click(switchOf("focus-row-badge-automation"));
    commitOf(sources, "session-cards-focus");
    expect(sentProfile(send)).toEqual([{ type: "set_focus_profile", profile: { sections: { git: false, "badge-automation": true } } }]);
  });

  // test-plan #E16
  it("E16: Hide then Show on `process` leaves it unset: the tab stays clean and Save sends nothing", () => {
    const { send, sources } = mount({ global: {}, folders: {} }, undefined, FOCUS, focusOpts());
    fireEvent.click(switchOf("focus-row-process"));
    expect(sources.get("session-cards-focus")?.isDirty).toBe(true);
    fireEvent.click(switchOf("focus-row-process"));
    expect(sources.get("session-cards-focus")?.isDirty).toBe(false);
    commitOf(sources, "session-cards-focus");
    expect(send).not.toHaveBeenCalled();
  });

  // test-plan #E17
  it("E17: Reset to default with the built-in profile is a no-op", () => {
    const { send, sources } = mount({ global: {}, folders: {} }, undefined, FOCUS, focusOpts());
    fireEvent.click(screen.getByTestId("focus-reset"));
    expect(sources.get("session-cards-focus")?.isDirty).toBe(false);
    commitOf(sources, "session-cards-focus");
    expect(send).not.toHaveBeenCalled();
  });

  // test-plan #E18
  it("E18: edits apply in order: Reset then Show, and Copy from Normal then Hide", () => {
    const stored = { sections: { git: true }, folderListMode: "classic" as const };
    const a = mount({ global: {}, folders: {}, focus: { enabled: false, profile: stored } }, undefined, FOCUS, focusOpts({ folderListMode: "classic" }));
    expect(a.sources.get("session-cards-focus")?.isDirty).toBe(false);
    fireEvent.click(screen.getByTestId("focus-reset"));
    expect(a.sources.get("session-cards-focus")?.isDirty).toBe(true);
    fireEvent.click(switchOf("focus-row-tags"));
    commitOf(a.sources, "session-cards-focus");
    const [{ profile: pa }] = sentProfile(a.send);
    expect(pa.sections).toEqual({ ...builtinProfileFor(Object.keys(pa.sections)).sections, tags: true });
    expect(pa.folderListMode).toBe("accordion");
    a.unmount();

    const b = mount({ global: {}, folders: {}, focus: { enabled: false, profile: stored } }, undefined, FOCUS, focusOpts({ folderListMode: "classic" }));
    fireEvent.click(screen.getByTestId("focus-copy-normal"));
    fireEvent.click(switchOf("focus-row-tags"));
    commitOf(b.sources, "session-cards-focus");
    const [{ profile: pb }] = sentProfile(b.send);
    expect(pb.sections.tags).toBe(false);
    expect(pb.sections.git).toBe(true);
    expect(pb.sections.process).toBe(true);
    expect(pb.folderListMode).toBe("classic");
  });

  // test-plan #E19
  it("E19: Copy from Normal uses the Normal draft and the saved list mode", () => {
    const m = mount({ global: {}, folders: {} }, undefined, "/settings/session-cards", focusOpts({ folderListMode: "classic" }));
    fireEvent.click(switchOf("card-row-process")); // unsaved Normal edit: process off
    fireEvent.click(tab("Focus mode"));
    expect(reads("focus-row-process")).toBe("Hide"); // follows the Normal draft
    expect(within(screen.getByTestId("focus-row-process")).getByTestId("focus-follows-process")).toBeTruthy();
    expect(screen.getByTestId("pv-folder").querySelector('[data-card-part="process"]')).toBeNull();
    fireEvent.click(screen.getByTestId("focus-copy-normal"));
    commitOf(m.sources, "session-cards-focus");
    const [{ profile }] = sentProfile(m.send);
    expect(profile.sections.process).toBe(false);
    expect(profile.sections.git).toBe(true);
    expect(profile.folderListMode).toBe("classic");
  });

  // test-plan #E20
  it("E20: editing the Focus profile never toggles Focus mode", () => {
    const m = mount({ global: {}, folders: {}, focus: { enabled: false } }, undefined, FOCUS, focusOpts());
    fireEvent.click(switchOf("focus-row-tags"));
    commitOf(m.sources, "session-cards-focus");
    fireEvent.click(switchOf("focus-row-spawn"));
    act(() => m.sources.get("session-cards-focus")?.reset());
    expect(m.send.mock.calls.some((c) => c[0].type === "set_focus_mode")).toBe(false);
  });

  // test-plan #E21
  it("E21: every Focus row has a help tip", () => {
    mount({ global: {}, folders: {} }, undefined, FOCUS, focusOpts());
    const rows = within(screen.getByTestId("card-sections-settings")).getAllByTestId(/^focus-row-/);
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) {
      fireEvent.click(within(r).getByTestId("settings-help"));
      expect(within(r).getByTestId("settings-help-tip").textContent?.length ?? 0).toBeGreaterThan(10);
    }
  });

  // test-plan #E22
  it("E22: the status line says whether Focus mode is off or on", () => {
    const off = mount({ global: {}, folders: {}, focus: { enabled: false } }, undefined, FOCUS, focusOpts());
    expect(screen.getByTestId("cards-focus-status").textContent).toMatch(/off/i);
    off.unmount();
    mount({ global: {}, folders: {}, focus: { enabled: true } }, undefined, FOCUS, focusOpts());
    expect(screen.getByTestId("cards-focus-status").textContent).toMatch(/\bon\b/i);
  });

  // test-plan #F10
  it("F10: unsaved edits on both tabs survive switching tabs", () => {
    mount({ global: {}, folders: {} }, undefined, "/settings/session-cards", focusOpts());
    fireEvent.click(switchOf("card-row-git"));
    fireEvent.click(tab("Focus mode"));
    fireEvent.click(switchOf("focus-row-tags"));
    fireEvent.click(tab("Normal"));
    expect(switchOf("card-row-git").getAttribute("aria-checked")).toBe("false");
    fireEvent.click(tab("Focus mode"));
    expect(reads("focus-row-tags")).toBe("Show");
    fireEvent.click(tab("Normal"));
    expect(switchOf("card-row-git").getAttribute("aria-checked")).toBe("false");
  });

  it("E11 (Focus tab): every Focus row control is disabled without a write path", () => {
    mount({ global: {}, folders: {} }, undefined, FOCUS, focusOpts({ canWrite: false }));
    const controls = within(screen.getByTestId("card-sections-settings")).getAllByRole("switch") as HTMLButtonElement[];
    expect(controls.length).toBeGreaterThan(10);
    for (const r of within(screen.getByTestId("focus-row-folderListMode")).getAllByRole("radio") as HTMLButtonElement[]) controls.push(r); // list-mode radios too
    expect(controls.every((c) => c.disabled)).toBe(true);
    expect((screen.getByTestId("focus-reset") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("focus-copy-normal") as HTMLButtonElement).disabled).toBe(true);
  });
});


describe("Session cards page — Focus notice (settings-fixes-r2 group 5)", () => {
  // test-plan #E23
  it("E23: Focus on, Normal tab: a notice above the rows turns Focus off or opens the Focus tab", () => {
    const { send, loc } = mount({ global: {}, folders: {}, focus: { enabled: true } });
    const notice = screen.getByTestId("focus-notice");
    const rows = screen.getByTestId("card-sections-settings");
    expect(notice.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByTestId("focus-notice-off"));
    expect(send).toHaveBeenCalledWith({ type: "set_focus_mode", enabled: false });
    fireEvent.click(screen.getByTestId("focus-notice-edit"));
    expect(loc.history?.at(-1)).toBe("/settings/session-cards?view=focus");
    expect(selectedTab()).toBe("Focus mode");
  });

  // test-plan #E24
  it("E24: no notice on the Focus tab; the folder page notice has no Edit link", () => {
    const g = mount({ global: {}, folders: {}, focus: { enabled: true } }, undefined, FOCUS);
    expect(screen.queryByTestId("focus-notice")).toBeNull();
    g.unmount();
    mount({ global: {}, folders: {}, focus: { enabled: true } }, { cwd: "/a", name: "a" });
    expect(screen.getByTestId("focus-notice")).toBeTruthy();
    expect(screen.queryByTestId("focus-notice-edit")).toBeNull();
  });

  // test-plan #E25
  it("E25: the global page has no Focus note in Advanced", () => {
    mount({ global: {}, folders: {}, focus: { enabled: true } });
    const advanced = screen.queryByRole("button", { name: /^Advanced/ });
    if (advanced) fireEvent.click(advanced);
    expect(screen.queryByTestId("cards-focus-note")).toBeNull();
  });
});
