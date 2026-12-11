/**
 * Desktop header ↔ drawer (test-plan #E63, #F9). See change: add-context-breakdown-view.
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeBreakdown, USAGE } from "../../lib/__tests__/context-breakdown-fixtures.js";
import { createInitialState } from "../../lib/chat/event-reducer.js";
import { ContextBreakdownDrawer } from "../session/ContextBreakdownDrawer.js";
import { SessionHeader } from "../session/SessionHeader.js";
import { SplitWorkspaceProvider } from "../split/SplitWorkspaceContext.js";

// Footer asserts a local wall-clock time: timestamps are built from LOCAL components (not Date.UTC), so the
// expectation is host-zone independent without mutating process.env.TZ, which is not thread-safe (test-plan #F9/#F20).

vi.mock("../../hooks/useMobile.js", () => ({ useMobile: () => false }));

afterEach(cleanup);
beforeEach(() => localStorage.clear());

const session = { id: "s1", name: "S", status: "idle", cwd: "/tmp", startedAt: Date.now() - 60_000 } as DashboardSession;

function App({ measuredAt, showContextRing = true }: { measuredAt: number; showContextRing?: boolean }) {
  const [open, setOpen] = useState(false);
  const breakdown = makeBreakdown({ measuredAt });
  const state = { ...createInitialState(), contextUsage: USAGE, contextBreakdown: breakdown };
  return createElement(
    SplitWorkspaceProvider,
    { sessionId: "s1", cwd: "/tmp", orientation: "h", children: null } as never,
    createElement(SessionHeader, { session, state, showContextRing, onOpenContextBreakdown: () => setOpen(true) }),
    createElement("main", { "data-testid": "chat" }, "chat"),
    open ? createElement(ContextBreakdownDrawer, { breakdown, usage: USAGE, onClose: () => setOpen(false) }) : null,
  );
}

describe("SessionHeader + context breakdown (desktop)", () => {
  it("E63 the contextUsageBar preference hides the ring button", () => {
    render(createElement(App, { measuredAt: new Date(2026, 11, 8, 12, 41).getTime(), showContextRing: false }));
    expect(screen.queryByRole("button", { name: /show breakdown/ })).toBeNull();
  });

  it.each([
    [new Date(2026, 11, 8, 12, 41).getTime(), "12:41"],
    [new Date(2026, 11, 8, 9, 5).getTime(), "09:05"],
    [new Date(2026, 11, 8, 13, 5).getTime(), "13:05"],
  ])("F9 Details closes the popover and opens a non-modal drawer; chat stays; footer %#", (measuredAt, hhmm) => {
    render(createElement(App, { measuredAt }));
    fireEvent.click(screen.getByRole("button", { name: /show breakdown/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Context usage" })).getByRole("button", { name: "Details" }));
    expect(screen.queryByRole("dialog", { name: "Context usage" })).toBeNull();
    const drawer = screen.getByRole("complementary", { name: "Context breakdown" });
    expect(drawer.getAttribute("aria-modal")).toBeNull();
    expect(screen.getByTestId("chat")).toBeTruthy();
    expect(within(drawer).getByText(`Estimated from the last measured request (${hhmm}).`)).toBeTruthy();
  });
});
