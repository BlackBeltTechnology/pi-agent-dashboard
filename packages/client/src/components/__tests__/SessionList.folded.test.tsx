/**
 * Sidebar with sessions folded into another session's card: lead present / absent, the
 * section switched off or not declared, search, ended counts, seek, and a phone.
 * See change: agent-teams-docked-panel (task 6.2).
 */
import { createSlotRegistry, PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { CardSectionPrefs } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { CardSectionsProvider } from "../../lib/state/CardSectionsContext.js";
import { SessionList } from "../session/SessionList.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";
import { setSidebarSearch } from "./sidebar-search-helper.js";

vi.mock("../../hooks/useMobile.js", () => ({ useMobile: vi.fn(() => false) }));

const NOW = Date.now();
const mk = (id: string, over: Partial<DashboardSession> = {}) =>
  ({ id, cwd: "/repo", source: "tui", status: "active", startedAt: NOW, tokensIn: 0, tokensOut: 0, cost: 0, name: `Name ${id}`, ...over }) as DashboardSession;
const mate = (id: string, over: Partial<DashboardSession> = {}) => mk(id, { foldedUnder: { sessionId: "lead", sectionId: "team" }, ...over });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
});
afterEach(async () => {
  cleanup();
  const { useMobile } = await import("../../hooks/useMobile.js");
  (useMobile as ReturnType<typeof vi.fn>).mockReturnValue(false);
});

function registry(declared: boolean) {
  const r = createSlotRegistry();
  if (declared) r.registerPlugin({ id: "p", displayName: "P", cardSections: [{ id: "team", label: "TEAM", slot: "session-card-team" }] });
  r.addClaim({ pluginId: "p", priority: 1, slot: "session-card-team", predicate: ((s: DashboardSession) => s.id === "lead") as never, Component: () => <span data-testid="team-claim" /> });
  return r;
}

function renderList(sessions: DashboardSession[], opts: { prefs?: CardSectionPrefs; declared?: boolean; props?: Partial<ComponentProps<typeof SessionList>> } = {}) {
  const { hook } = memoryLocation({ path: "/", static: true });
  const onSelect = vi.fn();
  const reg = registry(opts.declared !== false);
  const tree = (props: Partial<ComponentProps<typeof SessionList>> = {}) => (
    <Router hook={hook}>
      <ThemeProvider>
        <CardSectionsProvider value={{ prefs: opts.prefs ?? {} }}>
          <PluginContextProvider registry={reg} sessions={sessions}>
            <SessionList sessions={sessions} onSelect={onSelect} {...opts.props} {...props} />
          </PluginContextProvider>
        </CardSectionsProvider>
      </ThemeProvider>
    </Router>
  );
  const view = render(tree());
  return { onSelect, rerender: (props: Partial<ComponentProps<typeof SessionList>>) => view.rerender(tree(props)) };
}
const cards = () => [...document.querySelectorAll("[data-session-id]")].map((e) => e.getAttribute("data-session-id")).sort();

describe("SessionList with folded sessions", () => {
  it("lists one card for the team while the lead's card shows the section", () => {
    renderList([mk("lead"), mate("a"), mate("b"), mk("other")]);
    expect(cards()).toEqual(["lead", "other"]);
    expect(screen.getAllByTestId("team-claim")).toHaveLength(1);
  });

  it("lists the teammates again when the lead is absent, the section is off, or no plugin declares it", () => {
    renderList([mate("a"), mk("other")]);
    expect(cards()).toEqual(["a", "other"]);
    cleanup();
    renderList([mk("lead"), mate("a")], { prefs: { global: { team: false } } });
    expect(cards()).toEqual(["a", "lead"]);
    cleanup();
    renderList([mk("lead"), mate("a")], { declared: false });
    expect(cards()).toEqual(["a", "lead"]);
  });

  it("lists every session on a phone, whose cards have no subcards", async () => {
    const { useMobile } = await import("../../hooks/useMobile.js");
    (useMobile as ReturnType<typeof vi.fn>).mockReturnValue(true);
    renderList([mk("lead"), mate("a")]);
    expect(cards()).toEqual(["a", "lead"]);
  });

  it("a search that matches a folded session shows its own card", () => {
    renderList([mk("lead"), mate("a"), mate("b")]);
    setSidebarSearch("sessions", "Name a");
    expect(cards()).toEqual(["a"]);
  });

  it("folded ended sessions are not offered under the ended expander", () => {
    renderList([mk("lead"), mate("a", { status: "ended" }), mk("old", { status: "ended" })], { props: { endedTotalsMap: new Map([["/repo", 2]]) } as never });
    expect(screen.getByTestId("folder-ended-toggle-/repo").getAttribute("aria-label")).toMatch(/\b1\b/);
    cleanup();
    renderList([mk("lead"), mate("a", { status: "ended" })], { props: { endedTotalsMap: new Map([["/repo", 1]]) } as never });
    expect(screen.queryByTestId("folder-ended-toggle-/repo")).toBeNull();
  });

  it("a selected folded session does not keep an empty folder on screen", () => {
    renderList([mk("lead"), mate("a", { cwd: "/elsewhere" })], { props: { selectedId: "a" } });
    expect(cards()).toEqual(["lead"]);
    expect(document.body.textContent).not.toContain("elsewhere");
  });

  it("seeking to a folded session selects it and reveals the card it is part of", async () => {
    const { onSelect, rerender } = renderList([mk("lead"), mate("a")]);
    const lead = document.querySelector('[data-session-id="lead"]') as HTMLElement;
    lead.getBoundingClientRect = () => ({ height: 40 }) as DOMRect;
    rerender({ revealRequest: { sessionId: "a", nonce: 1 } } as never);
    await act(async () => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    expect(onSelect).toHaveBeenCalledWith("a");
    expect(onSelect).not.toHaveBeenCalledWith("lead");
    expect(lead.classList.contains("card-seek-flash")).toBe(true);
  });
});
