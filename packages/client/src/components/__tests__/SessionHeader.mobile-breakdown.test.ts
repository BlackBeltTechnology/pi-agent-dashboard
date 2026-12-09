/**
 * Mobile ring popover + full-screen sheet (test-plan #F7, #F8, #F20c). See change: add-context-breakdown-view.
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBreakdown, toolList, USAGE } from "../../lib/__tests__/context-breakdown-fixtures.js";
import { createInitialState } from "../../lib/chat/event-reducer.js";
import { SessionHeader } from "../session/SessionHeader.js";
import { SplitWorkspaceProvider } from "../split/SplitWorkspaceContext.js";

vi.mock("../../hooks/useMobile.js", () => ({ useMobile: () => true }));
vi.mock("../shell/MobileActionMenu.js", () => ({ MobileActionMenu: () => null }));

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const session = { id: "sMob", name: "M", status: "idle", cwd: "/tmp", startedAt: Date.now() - 60_000 } as DashboardSession;
const header = (over: object = {}, cost = 0) =>
  createElement(
    SplitWorkspaceProvider,
    { sessionId: "sMob", cwd: "/tmp", orientation: "v", children: null } as never,
    createElement(SessionHeader, { session, state: { ...createInitialState(), cost, contextBreakdown: makeBreakdown(), ...over }, mobileActions: {}, contextUsage: USAGE }),
  );
const ringBtn = () => screen.getByTestId("context-ring-button");
const sheet = () => screen.getByRole("dialog", { name: "Context breakdown" });
// The sheet is a lazy chunk: wait for it after opening.
const sheetReady = () => screen.findByRole("dialog", { name: "Context breakdown" });

function openSheet() {
  fireEvent.click(ringBtn());
  fireEvent.click(within(screen.getByRole("dialog", { name: "Context usage" })).getByRole("button", { name: "Details" }));
}

describe("mobile ring popover", () => {
  it("F7 reads pct · tokens · cost; Escape and outside tap return focus to the ring button", () => {
    const view = render(header({}, 0.99));
    fireEvent.click(ringBtn());
    expect(screen.getByRole("dialog", { name: "Context usage" }).textContent).toContain("13% · 127.0k of 1.0M tokens · $0.99");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(ringBtn());
    fireEvent.click(ringBtn());
    fireEvent.touchStart(document.body);
    expect(screen.queryByRole("dialog")).toBeNull();
    view.unmount();
    render(header({}, 0));
    fireEvent.click(ringBtn());
    const text = screen.getByRole("dialog", { name: "Context usage" }).textContent ?? "";
    expect(text).toContain("13% · 127.0k of 1.0M tokens");
    expect(text).not.toContain("$");
  });
});

describe("mobile breakdown sheet", () => {
  it("F8 Details opens a modal sheet with four tables; Back closes it and focuses the ring button", async () => {
    render(header());
    openSheet();
    const s = await sheetReady();
    expect(screen.queryByRole("dialog", { name: "Context usage" })).toBeNull();
    expect(s.getAttribute("aria-modal")).toBe("true");
    for (const id of ["tools", "files", "skills", "blocks"]) expect(within(s).getByTestId(`context-section-${id}`)).toBeTruthy();
    expect(within(s).getAllByRole("table")).toHaveLength(4);
    fireEvent.click(within(s).getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("dialog", { name: "Context breakdown" })).toBeNull();
    expect(document.activeElement).toBe(ringBtn());
  });

  it("F20c a newer breakdown re-renders the open sheet", async () => {
    const view = render(header({ contextBreakdown: makeBreakdown({ tools: toolList(45) }) }));
    openSheet();
    await sheetReady();
    expect(within(sheet()).getByRole("button", { name: "Show all (45)" })).toBeTruthy();
    view.rerender(header({ contextBreakdown: makeBreakdown({ counts: { tools: 46, contextFiles: 3, skills: 130 }, tools: toolList(46) }) }));
    expect(within(sheet()).getByRole("button", { name: "Show all (46)" })).toBeTruthy();
  });
});
