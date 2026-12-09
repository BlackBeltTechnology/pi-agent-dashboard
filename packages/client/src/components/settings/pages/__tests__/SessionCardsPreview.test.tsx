/**
 * Session cards preview: every visibility row changes the preview (test-plan #C1, #C2).
 * See change: settings-hotfix (4.1, 4.2).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { CARD_SECTION_IDS, type CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CardSectionsProvider } from "../../../../lib/state/CardSectionsContext.js";
import { ThemeProvider } from "../../ThemeProvider.js";
import { SessionCardsPreview } from "../SessionCardsPreview.js";

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({ matches: false, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
});
afterEach(cleanup);

const FLOWS_SECTION = { id: "flows-claim", displayName: "Flows", cardSections: [{ id: "flows", label: "FLOWS", slot: "session-card-flows" }] };

/** A registry with the add-ons that contribute card parts installed (status / memory / kb claims; `flows` declared). */
function installedRegistry(opts: { flows?: boolean } = {}) {
  const registry = createSlotRegistry();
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
            <SessionCardsPreview label="Global" />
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
    const dead = CARD_SECTION_IDS.filter((id) => id !== "spawn" && html([id], { registry }) === allOn);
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
