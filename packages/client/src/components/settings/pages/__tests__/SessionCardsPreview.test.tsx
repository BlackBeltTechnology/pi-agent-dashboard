/**
 * Session cards preview: every visibility row changes the preview (test-plan #C1, #C2).
 * See change: settings-hotfix (4.1, 4.2).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { CARD_SECTION_IDS, type CardSectionPrefs, cardSectionFolderKey } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { useOfferedCardSections } from "../../../../lib/session/card-section-meta.js";
import { CardSectionsProvider } from "../../../../lib/state/CardSectionsContext.js";
import { ThemeProvider } from "../../ThemeProvider.js";
import { previewPrefsForFolder, SessionCardsPreview } from "../SessionCardsPreview.js";

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
});
afterEach(cleanup);

const FLOWS_SECTION = { id: "flows-claim", displayName: "Flows", cardSections: [{ id: "flows", label: "FLOWS", slot: "session-card-flows" }] };

const KB_SECTION = { id: "kb-claim", displayName: "KB", cardSections: [{ id: "kb", label: "KB", slot: "worktree-card-section" }] };

/** A registry with the add-ons that contribute card parts installed (status / memory / kb claims; `flows` and `kb` declared). */
function installedRegistry(opts: { flows?: boolean } = {}) {
  const registry = createSlotRegistry();
  registry.registerPlugin(KB_SECTION);
  if (opts.flows) registry.registerPlugin(FLOWS_SECTION);
  const claim = (slot: string, testId: string) =>
    registry.addClaim({ pluginId: testId, priority: 100, slot: slot as never, Component: () => <span data-testid={testId}>x</span> });
  claim("session-card-badge", "status-claim");
  claim("session-card-memory", "memory-claim");
  claim("worktree-card-section", "kb-claim");
  if (opts.flows) claim("session-card-flows", "flows-claim");
  return registry;
}

/** Render the preview with `off` rows switched off; return its markup. `registry` lets a case install add-ons. */
function html(off: string[] = [], opts: { registry?: ReturnType<typeof createSlotRegistry> } = {}): string {
  const prefs: CardSectionPrefs = { global: Object.fromEntries(off.map((id) => [id, false])), folders: {} };
  const loc = memoryLocation({ path: "/settings/session-cards" });
  const registry = opts.registry ?? createSlotRegistry();
  const { container, unmount } = render(
    <Router hook={loc.hook}>
      <ThemeProvider>
        <PluginContextProvider registry={registry}>
          <CardSectionsProvider value={{ prefs, send: vi.fn(), connected: true }}>
            <SessionCardsPreview label="Global" prefs={prefs} />
          </CardSectionsProvider>
        </PluginContextProvider>
      </ThemeProvider>
    </Router>,
  );
  // Strip React `useId` / dnd-kit counters (they count up across renders) so only real differences remain.
  const out = container.innerHTML.replace(/[:\u00ab]r[0-9a-z]+[:\u00bb]/g, "ID").replace(/(Dnd\w+)-\d+/g, "$1");
  unmount();
  return out;
}

describe("SessionCardsPreview — every row changes the preview (#C1)", () => {
  it("renders differently from all-on once per CARD_SECTION_IDS id switched off", () => {
    const registry = installedRegistry();
    const allOn = html([], { registry });
    expect(html([], { registry })).toBe(allOn);
    // Decision: rows whose part is not drawn on the card are exempt (they don't change the preview) and instead carry a help tip (SessionCardsPage.test.tsx).
    // `spawn` is excluded: its part is two items of the session actions menu, which is closed in an inert preview
    // (design issue reported with settings-hotfix 4.4; no card part to render).
    const dead = [...CARD_SECTION_IDS, "kb"].filter((id) => id !== "spawn" && html([id], { registry }) === allOn);
    expect(dead).toEqual([]);
  });
});

describe("SessionCardsPreview — add-on rows and child rows (#C2)", () => {
  it("a child row (openspec-badge) changes the preview while its parent is on; parent off hides it either way", () => {
    const allOn = html();
    expect(allOn).toContain("openspec-activity-badge");
    const childOff = html(["openspec-badge"]);
    expect(childOff).not.toContain("openspec-activity-badge");
    expect(childOff).not.toBe(allOn);
    expect(html(["openspec"])).not.toContain("openspec-activity-badge");
    expect(html(["openspec", "openspec-badge"])).not.toContain("openspec-activity-badge");
  });

  it("an installed add-on (flows) shows its part, and its row off removes it; not installed → no part", () => {
    const registry = installedRegistry({ flows: true });
    const allOn = html([], { registry });
    expect(allOn).toContain("flows-claim");
    const off = html(["flows"], { registry });
    expect(off).not.toContain("flows-claim");
    expect(off).not.toBe(allOn);
    expect(html([], { registry: installedRegistry() })).not.toContain("flows-claim");
  });
});

describe("SessionCardsPreview — takes its prefs as an input (settings-fixes-r2 group 1)", () => {
  // test-plan #E1
  it("E1: the passed prefs win over the outer context (Focus on hides the git row)", () => {
    const render1 = (prefs: CardSectionPrefs) => {
      const loc = memoryLocation({ path: "/settings/session-cards" });
      return render(
        <Router hook={loc.hook}>
          <ThemeProvider>
            <PluginContextProvider registry={createSlotRegistry()}>
              <CardSectionsProvider value={{ prefs: { global: {}, folders: {} }, send: vi.fn(), connected: true }}>
                <SessionCardsPreview label="Global" prefs={prefs} />
              </CardSectionsProvider>
            </PluginContextProvider>
          </ThemeProvider>
        </Router>,
      );
    };
    const control = render1({ global: {}, folders: {} });
    expect(control.container.querySelector('[data-testid="session-card-git-row"]')).not.toBeNull();
    control.unmount();
    const focused = render1({ global: {}, folders: {}, focus: { enabled: true } });
    expect(focused.container.querySelector('[data-testid="session-card-git-row"]')).toBeNull();
  });

  // test-plan #E2
  it("E2: previewPrefsForFolder re-keys the folder overrides onto both example cwds and drops Focus", () => {
    const real: CardSectionPrefs = { global: { tags: false }, folders: { [cardSectionFolderKey("/a")]: { git: false }, [cardSectionFolderKey("/b")]: { tags: true } }, focus: { enabled: true } };
    const out = previewPrefsForFolder(real, cardSectionFolderKey("/a"));
    const keys = Object.keys(out.folders ?? {});
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(out.folders?.[k]).toEqual({ git: false });
    expect(out.global).toEqual({ tags: false });
    expect(out.focus).toBeUndefined();
  });
});

describe("SessionCardsPreview — every drawn row outlines its part (settings-fixes-r2 group 2)", () => {
  /** Registry with every contributing slot claimed (+ the declared FLOWS section); `memory` optional. */
  function fullRegistry(opts: { memory: boolean }) {
    const registry = createSlotRegistry();
    registry.registerPlugin(FLOWS_SECTION);
    registry.registerPlugin(KB_SECTION);
    const claim = (slot: string, pluginId: string) =>
      registry.addClaim({ pluginId, priority: 100, slot: slot as never, Component: () => <span data-testid={`${slot}-${pluginId}`}>x</span> });
    if (opts.memory) claim("session-card-memory", "memplug");
    claim("session-card-badge", "badgeplug");
    claim("session-card-action-bar", "barplug");
    claim("sidebar-folder-section", "pillplug");
    claim("worktree-card-section", "kbplug");
    claim("session-card-flows", "flows-claim");
    return registry;
  }
  function mountPreview(registry: ReturnType<typeof createSlotRegistry>) {
    const offered: string[] = [];
    const Probe = () => {
      offered.splice(0, offered.length, ...useOfferedCardSections().map((m) => m.id));
      return null;
    };
    const prefs: CardSectionPrefs = { global: {}, folders: {} };
    const loc = memoryLocation({ path: "/settings/session-cards" });
    const utils = render(
      <Router hook={loc.hook}>
        <ThemeProvider>
          <PluginContextProvider registry={registry}>
            <CardSectionsProvider value={{ prefs, send: vi.fn(), connected: true }}>
              <Probe />
              <SessionCardsPreview label="Global" prefs={prefs} />
            </CardSectionsProvider>
          </PluginContextProvider>
        </ThemeProvider>
      </Router>,
    );
    return { ...utils, offered };
  }

  // test-plan #E3
  it("E3: every offered id except spawn and fx-* has an outline target", () => {
    const { container, offered } = mountPreview(fullRegistry({ memory: true }));
    expect(offered).toEqual(expect.arrayContaining(["git", "memory", "folder-banner", "flows"]));
    expect(offered.some((id) => id.startsWith("badge-"))).toBe(true);
    expect(offered.some((id) => id.startsWith("actionbar-"))).toBe(true);
    expect(offered.some((id) => id.startsWith("pill-"))).toBe(true);
    const missing = offered.filter((id) => id !== "spawn" && !id.startsWith("fx-") && container.querySelector(`[data-card-part="${id}"]`) === null);
    expect(missing).toEqual([]);
  });

  // test-plan #E4
  it("E4: memory is not offered without a claim, so it has no target and is exempt", () => {
    const { container, offered } = mountPreview(fullRegistry({ memory: false }));
    expect(offered).not.toContain("memory");
    expect(container.querySelector('[data-card-part="memory"]')).toBeNull();
  });
});

// test-plan #F5. See change: add-app-bar-status-slot.
describe("SessionCardsPreview — machine-wide chips stay out", () => {
  it("F5: an app-bar-status claim does not render in the preview", () => {
    const registry = installedRegistry();
    registry.addClaim({ pluginId: "obs", priority: 100, slot: "app-bar-status", Component: () => <span data-testid="app-bar-chip">x</span> });
    const out = html([], { registry });
    expect(out).toContain("status-claim");
    expect(out).not.toContain("app-bar-chip");
  });
});
