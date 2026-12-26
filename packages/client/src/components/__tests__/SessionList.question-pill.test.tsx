/**
 * Sidebar header row 1 + the open-questions pill (sidebar-header spec; test-plan
 * #E17 host half, #F1 filter-bypass half). See change: add-pending-question-stack.
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { yoloStatus } from "../../lib/access-grants/yolo-status.js";
import { questionStore } from "../../lib/questions/question-store.js";
import { installFakeYoloServer, scopedSession, view } from "../access-grant/__tests__/yolo-test-server.js";
import { warmQuestionPanel } from "../questions/__tests__/panel-warmup.js";
import { row, rows } from "../questions/__tests__/question-fixtures.js";
import { SessionList } from "../session/SessionList.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";
import { setSidebarSearch } from "./sidebar-search-helper.js";

function TestRouter({ children }: { children: React.ReactNode }) {
  const { hook } = memoryLocation({ path: "/", static: true });
  return <Router hook={hook}>{children}</Router>;
}

const NOW = Date.now();
const mk = (id: string, over: Partial<DashboardSession> = {}) =>
  ({ id, cwd: "/repo", source: "tui", status: "active", startedAt: NOW, tokensIn: 0, tokensOut: 0, cost: 0, name: `Name ${id}`, ...over }) as DashboardSession;

// QuestionPanel is a lazy chunk: resolve it once so `fireEvent.click(pill)` renders the panel synchronously.
beforeAll(warmQuestionPanel);

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  questionStore.reset();
  yoloStatus.publish(view(installFakeYoloServer({ now: NOW })).yolo);
});
afterEach(() => {
  cleanup();
  questionStore.reset();
});

function renderList(sessions: DashboardSession[], onSelect = vi.fn(), onSeekToCard = vi.fn()) {
  render(
    <TestRouter>
      <ThemeProvider>
        <SessionList sessions={sessions} onSelect={onSelect} onSeekToCard={onSeekToCard} />
      </ThemeProvider>
    </TestRouter>,
  );
  return { row1: screen.getByTestId("header-app-bar"), onSelect, onSeekToCard };
}
const ids = (row1: HTMLElement) => [...row1.querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid"));

describe("sidebar header row 1 — notification control (E17)", () => {
  it("0 open: a plain bell named Notifications beside every other control", () => {
    act(() => questionStore.set([]));
    const before = ids(renderList([mk("s1")]).row1);
    expect(before).toContain("question-pill");
    expect(before).not.toContain("pill-count");
    expect(screen.getByTestId("question-pill").getAttribute("aria-label")).toBe("Notifications");
    expect(before).toEqual(expect.arrayContaining(["theme-picker-trigger", "discord-btn", "focus-toggle-btn", "settings-btn"]));
  });

  it("3 open: control names '3 open questions', every existing control still present", () => {
    act(() => questionStore.set([]));
    const before = ids(renderList([mk("s1")]).row1);
    cleanup();
    act(() => questionStore.set(rows(3)));
    const { row1 } = renderList([mk("s1")]);
    const pill = screen.getByTestId("question-pill");
    expect(row1.contains(pill)).toBe(true);
    expect(pill.getAttribute("aria-label")).toBe("Notifications, 3 open questions");
    // The count is part of the control, not an extra one.
    expect(ids(row1).filter((id) => id !== "pill-count")).toEqual(before);
  });

  it("is the first control of the right group when YOLO is active (YOLO adds no row-1 control)", () => {
    const server = installFakeYoloServer({ now: NOW });
    server.session = scopedSession(NOW, "/repo");
    yoloStatus.publish(view(server).yolo);
    act(() => questionStore.set(rows(1)));
    const { row1 } = renderList([mk("s1")]);
    const order = ids(row1);
    // First control of the right group, right after the left group (Focus is its last control).
    expect(order.indexOf("question-pill")).toBe(order.indexOf("focus-toggle-btn") + 1);
  });

  it("is the first control of the right group when YOLO is off", () => {
    act(() => questionStore.set(rows(1)));
    const { row1 } = renderList([mk("s1")]);
    const order = ids(row1);
    // First control of the right group, right after the left group (Focus is its last control).
    expect(order.indexOf("question-pill")).toBe(order.indexOf("focus-toggle-btn") + 1);
  });
});

describe("activation from the host (F1)", () => {
  it("visible session: selects it, reveals its card, no dialog", () => {
    act(() => questionStore.set([row({ id: "q1", sessionId: "s1" })]));
    const { onSelect, onSeekToCard } = renderList([mk("s1")]);
    fireEvent.click(screen.getByTestId("question-pill"));
    fireEvent.click(screen.getByTestId("question-row-q1"));
    expect(onSelect).toHaveBeenCalledWith("s1");
    expect(onSeekToCard).toHaveBeenCalledWith("s1");
    expect(screen.queryByTestId("question-dialog")).toBeNull();
  });

  it("session filtered out by the search filter: filter bypassed, session selected", () => {
    act(() => questionStore.set([row({ id: "q1", sessionId: "s1" })]));
    const { onSelect } = renderList([mk("s1", { name: "Alpha" })]);
    const search = setSidebarSearch("sessions", "zzz-no-match");
    expect(search.value).toBe("zzz-no-match");
    fireEvent.click(screen.getByTestId("question-pill"));
    fireEvent.click(screen.getByTestId("question-row-q1"));
    expect(search.value).toBe("");
    expect(onSelect).toHaveBeenCalledWith("s1");
  });

  it("E15: opening a question session resets both queries and the search scope to Sessions", () => {
    act(() => questionStore.set([row({ id: "q1", sessionId: "s1" })]));
    renderList([mk("s1", { name: "Alpha" })]);
    setSidebarSearch("sessions", "auth");
    setSidebarSearch("folders", "dash");
    expect(screen.getByTestId("search-scope-folders").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByTestId("question-pill"));
    fireEvent.click(screen.getByTestId("question-row-q1"));
    expect(screen.getByTestId("search-scope-sessions").getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByTestId("session-search-input") as HTMLInputElement).value).toBe("");
    expect(screen.queryByTestId("search-chip")).toBeNull();
    fireEvent.click(screen.getByTestId("search-scope-folders"));
    expect((screen.getByTestId("workspace-filter-input") as HTMLInputElement).value).toBe("");
  });

  it("hidden automation session: dialog opens, no selection", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: false, status: 404, json: async () => ({ success: false, error: "nf" }) }));
    const hidden = mk("s1", { kind: "automation", backgroundRun: { visibility: "hidden" }, automationRun: { name: "n", runId: "r", visibility: "hidden" } });
    act(() => questionStore.set([row({ id: "q1", sessionId: "s1" })]));
    const { onSelect } = renderList([hidden]);
    fireEvent.click(screen.getByTestId("question-pill"));
    fireEvent.click(screen.getByTestId("question-row-q1"));
    // The dialog is a lazy chunk (kept off the entry bundle): wait for it.
    expect(await screen.findByTestId("question-dialog")).toBeTruthy();
    expect(onSelect).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
