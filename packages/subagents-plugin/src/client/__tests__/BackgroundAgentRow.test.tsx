/**
 * BackgroundAgentRow content per state, the background dock group (no steps meta, asking
 * pinned first) and the foreground group keeping `type · N steps`.
 *
 * See change: background-subagent-ux (test-plan #E14, #E15; D4).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, render, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";

let subagents: ReadonlyMap<string, SubagentState> = new Map();

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => subagents,
}));

const { BackgroundAgentRow, viewOfSubagent } = await import("../BackgroundAgentRow.js");
const { BackgroundSubagentDockGroup, SubagentDockGroup } = await import("../SubagentDockGroup.js");
const { sessionEventReducer } = await import("../sessionEventReducer.js");
const { subagentSlot, subagentsOf } = await import("../pluginState.js");

const NOW = new Date("2026-01-01T00:00:00.000Z").getTime();
const session = { id: "s1", cwd: "/repo", source: "tui", status: "active", startedAt: 0 } as DashboardSession;

const bgSub = (over: Partial<SubagentState> & Record<string, unknown> & { id: string }): SubagentState =>
  ({
    type: "Audit",
    displayName: "audit",
    description: "review diff",
    status: "running",
    startedAt: NOW - 180_000,
    stoppable: true,
    background: true,
    entries: [
      { kind: "text", text: "step one", ts: 1 },
      { kind: "text", text: "step two", ts: 2 },
    ],
    ...over,
  }) as SubagentState;

const renderRow = (s: SubagentState) => render(<BackgroundAgentRow sessionId="s1" view={viewOfSubagent(s)} />);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  subagents = new Map();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("BackgroundAgentRow — content per state (#E14)", () => {
  it.each([
    [
      "running",
      bgSub({ id: "bg-run", liveBlock: { blockId: 1, kind: "text", text: "streaming the docs", end: 18, gap: false } }),
      { meta: null, latest: "streaming the docs", stop: true, open: "link", elapsed: true },
    ],
    [
      "asking",
      bgSub({ id: "bg-ask", asking: { questionId: "q3", question: "Include tests/fixtures in scope?" } }),
      { meta: "asking", latest: "Include tests/fixtures in scope?", stop: true, open: "link", elapsed: true },
    ],
    [
      "completed",
      bgSub({ id: "bg-done", status: "completed", durationMs: 302_000, result: "Wrote 6 FAQ entries\nmore lines" }),
      { meta: "5m 02s", latest: "Wrote 6 FAQ entries", stop: false, open: "link", elapsed: false },
    ],
    ["stopped", bgSub({ id: "bg-stop", status: "stopped" }), { meta: "stopped", latest: null, stop: false, open: "link", elapsed: false }],
    [
      "failed",
      bgSub({ id: "bg-fail", status: "failed", error: "provider error: 529 overloaded" }),
      { meta: "failed", latest: "provider error: 529 overloaded", stop: false, open: "link", elapsed: false },
    ],
    [
      "queued",
      bgSub({ id: "bg-q", status: "created", queuePosition: 2 }),
      { meta: "#2 in queue", latest: null, stop: true, open: "disabled", elapsed: false },
    ],
  ])("%s", (state, s, want) => {
    const view = renderRow(s);
    const row = view.getByTestId("background-agent-row");
    expect(row.getAttribute("data-state")).toBe(state);
    expect(view.queryByTestId("composer-dock-row-meta")?.textContent ?? null).toBe(want.meta);
    expect(view.queryByTestId("background-agent-row-latest")?.textContent ?? null).toBe(want.latest);
    expect(view.queryAllByTestId("composer-dock-row-elapsed")).toHaveLength(want.elapsed ? 1 : 0);
    expect(view.queryAllByRole("button", { name: /Stop subagent|Remove subagent/ })).toHaveLength(want.stop ? 1 : 0);
    if (want.open === "link") expect(view.getByRole("link", { name: /Open subagent/ })).toBeTruthy();
    else expect((view.getByRole("button", { name: /Open subagent/ }) as HTMLButtonElement).disabled).toBe(true);
    // Never the steps meta, the bg- id, or a new-window icon (Open is text only).
    expect(row.textContent).not.toMatch(/steps?\b/);
    expect(row.textContent).not.toContain("bg-");
    expect(within(row).queryByRole("link")?.querySelector("svg") ?? null).toBeNull();
  });
});

it("a question on a not-yet-started row shows asking, not queued", () => {
  const view = renderRow(bgSub({ id: "bg-early", status: "created", asking: { questionId: "q1", question: "Scope?" } }));
  expect(view.getByTestId("background-agent-row").getAttribute("data-state")).toBe("asking");
});

describe("dock groups (#E15, D4 pinning)", () => {
  const started = (background: boolean) => {
    let state = { pluginState: subagentSlot(new Map()) };
    state = sessionEventReducer.reduce(state, {
      eventType: "subagent_started",
      timestamp: NOW - 1000,
      data: {
        id: "a1",
        details: {
          subagentType: "batch-applier-b",
          description: "Apply nav-waits-in-rules",
          displayName: "batch-applier-b",
          status: "running",
          ...(background ? { background: true } : {}),
        },
      },
    }) as typeof state;
    state = sessionEventReducer.reduce(state, {
      eventType: "subagent_entry",
      timestamp: NOW - 500,
      data: { agentId: "a1", index: 0, entry: { kind: "text", text: "x", ts: 1 } },
    }) as typeof state;
    return subagentsOf(state);
  };

  it("foreground keeps `type · N steps`; background shows no steps meta", () => {
    subagents = started(false);
    const fg = render(<SubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    expect(fg.getByTestId("composer-dock-row-meta").textContent).toBe("batch-applier-b · 1 step");
    fg.unmount();
    subagents = started(true);
    const bg = render(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    expect(bg.getByTestId("composer-dock-row-title").textContent).toBe("batch-applier-b");
    expect(bg.queryByTestId("composer-dock-row-meta")).toBeNull();
    expect(bg.container.textContent).not.toMatch(/step/);
  });

  it("renders asking rows first inside the sticky wrapper", () => {
    subagents = new Map(
      [
        bgSub({ id: "r1", displayName: "r1" }),
        bgSub({ id: "ask", displayName: "ask", asking: { questionId: "q1" } }),
        bgSub({ id: "r2", displayName: "r2" }),
      ].map((s) => [s.id, s]),
    );
    const view = render(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    const titles = view.getAllByTestId("composer-dock-row-title").map((e) => e.textContent);
    expect(titles).toEqual(["ask", "r1", "r2"]);
    const pinned = view.getByTestId("background-asking-pinned");
    expect(pinned.className).toContain("sticky");
    expect(within(pinned).getByText("ask")).toBeTruthy();
  });
});
