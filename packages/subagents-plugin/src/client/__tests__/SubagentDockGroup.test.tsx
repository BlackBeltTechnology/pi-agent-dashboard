/**
 * SubagentDockGroup — the subagents plugin's `composer-dock-process-group` claim.
 * Rows mode lists running + pending subagents via `ComposerDockRow`; summary
 * mode renders no DOM and reports `{ count, noun }`.
 *
 * See change: add-composer-dock (task 3.3, test-plan #E25).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubagentState } from "../types.js";
import { subagentSlot, subagentsOf } from "../pluginState.js";

let subagents: ReadonlyMap<string, SubagentState> = new Map();

vi.mock("@blackbelt-technology/dashboard-plugin-runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@blackbelt-technology/dashboard-plugin-runtime")>()),
  useSessionPluginState: () => subagents,
}));

const { SubagentDockGroup } = await import("../SubagentDockGroup.js");
const { sessionEventReducer } = await import("../sessionEventReducer.js");

const NOW = new Date("2026-01-01T00:00:00.000Z").getTime();
const session = { id: "s1", cwd: "/repo", source: "tui", status: "active", startedAt: 0 } as DashboardSession;

function sub(over: Partial<SubagentState> & { id: string }): SubagentState {
  return { type: "Explore", description: "Map the repo", status: "running", ...over };
}

function mapOf(...states: SubagentState[]): ReadonlyMap<string, SubagentState> {
  return new Map(states.map((s) => [s.id, s]));
}

function renderGroup(mode: "summary" | "rows", reportSummary = vi.fn()) {
  const view = render(
    <SubagentDockGroup session={session} pluginContext={{}} mode={mode} reportSummary={reportSummary} />,
  );
  return { ...view, reportSummary };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  subagents = new Map();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("SubagentDockGroup — rows mode", () => {
  it("renders a running subagent: name, task, role · steps, elapsed, Open link", () => {
    subagents = mapOf(
      sub({
        id: "a1",
        displayName: "explorer",
        description: "Map the repo",
        startedAt: NOW - 12_000,
        entries: [
          { kind: "text", text: "a", ts: 1 },
          { kind: "text", text: "b", ts: 2 },
          { kind: "text", text: "c", ts: 3 },
        ],
      }),
    );
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-title").textContent).toBe("explorer");
    expect(screen.getByTestId("composer-dock-row-detail").textContent).toBe("Map the repo");
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("Explore · 3 steps");
    expect(screen.getByTestId("composer-dock-row-elapsed").textContent).toBe("12s");
    const open = screen.getByRole("link", { name: /Open subagent explorer/ });
    expect(open.getAttribute("href")).toBe("/session/s1/subagent/a1");
  });

  it("marks a not-yet-started subagent `pending` with no elapsed time (#E25)", () => {
    subagents = mapOf(sub({ id: "a2", status: "created", displayName: "queued-one" }));
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("pending");
    expect(screen.queryByTestId("composer-dock-row-elapsed")).toBeNull();
    expect(screen.getByRole("link", { name: /Open subagent queued-one/ }).getAttribute("href")).toBe(
      "/session/s1/subagent/a2",
    );
  });

  it("falls back to the type for the name and omits steps when there are none", () => {
    subagents = mapOf(sub({ id: "a3", type: "general-purpose", startedAt: NOW }));
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-title").textContent).toBe("general-purpose");
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("general-purpose");
  });

  it("lists only running and pending subagents, once each even when dual-indexed", () => {
    const running = sub({ id: "a1", agentSessionId: "sess-a1", startedAt: NOW });
    subagents = new Map<string, SubagentState>([
      ["a1", running],
      ["sess-a1", running],
      ["a2", sub({ id: "a2", status: "completed" })],
      ["a3", sub({ id: "a3", status: "failed" })],
      ["a4", sub({ id: "a4", status: "created" })],
    ]);
    renderGroup("rows");
    expect(screen.getAllByTestId("composer-dock-row")).toHaveLength(2);
  });

  // See change: subagent-queue-visibility (review B3, test-plan #E11).
  it("shows a queued subagent as waiting: `#n in queue`, no run timer", () => {
    subagents = mapOf(
      sub({ id: "q1", status: "running", queuePosition: 2, startedAt: NOW - 30_000, displayName: "waiter" }),
      sub({ id: "q2", status: "created", queuePosition: 1 }),
    );
    renderGroup("rows");
    const metas = screen.getAllByTestId("composer-dock-row-meta").map((m) => m.textContent);
    expect(metas).toEqual(["#2 in queue", "#1 in queue"]);
    expect(screen.queryByTestId("composer-dock-row-elapsed")).toBeNull();
  });

  it("a running subagent whose slot was granted is no longer shown as queued", () => {
    subagents = mapOf(sub({ id: "r1", status: "running", queuePosition: 0, slotGrantedAt: NOW - 5_000, startedAt: NOW - 60_000 }));
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("Explore");
    // Run time counts from the slot grant, not from the call (spec: wait is not run time).
    expect(screen.getByTestId("composer-dock-row-elapsed").textContent).toBe("5s");
  });

  it("a stopped subagent leaves the Processes lane like any finished one", () => {
    subagents = mapOf(sub({ id: "s1", status: "stopped", stopReason: "queued" }), sub({ id: "a1", startedAt: NOW }));
    renderGroup("rows");
    expect(screen.getAllByTestId("composer-dock-row")).toHaveLength(1);
  });

  it("renders nothing with zero subagents", () => {
    const { container } = renderGroup("rows");
    expect(container.innerHTML).toBe("");
  });
});

describe("SubagentDockGroup — summary mode", () => {
  it("renders no DOM and reports the active count", () => {
    subagents = mapOf(sub({ id: "a1" }), sub({ id: "a2", status: "created" }), sub({ id: "a3", status: "completed" }));
    const { container, reportSummary } = renderGroup("summary");
    expect(container.innerHTML).toBe("");
    expect(reportSummary).toHaveBeenCalledTimes(1);
    expect(reportSummary).toHaveBeenCalledWith({ count: 2, noun: "subagents" });
  });

  it("agrees the noun with the count (1 → subagent)", () => {
    subagents = mapOf(sub({ id: "a1" }));
    const { reportSummary } = renderGroup("summary");
    expect(reportSummary).toHaveBeenCalledWith({ count: 1, noun: "subagent" });
  });

  it("reports null with zero subagents", () => {
    const { container, reportSummary } = renderGroup("summary");
    expect(container.innerHTML).toBe("");
    expect(reportSummary).toHaveBeenCalledTimes(1);
    expect(reportSummary).toHaveBeenCalledWith(null);
  });

  it("re-reports on a count change but not on an unrelated re-render", () => {
    subagents = mapOf(sub({ id: "a1" }));
    const reportSummary = vi.fn();
    const { rerender } = renderGroup("summary", reportSummary);
    // A fresh `reportSummary` identity per render must not loop or re-report.
    rerender(
      <SubagentDockGroup session={session} pluginContext={{}} mode="summary" reportSummary={(s) => reportSummary(s)} />,
    );
    expect(reportSummary).toHaveBeenCalledTimes(1);
    subagents = mapOf(sub({ id: "a1" }), sub({ id: "a2" }));
    rerender(
      <SubagentDockGroup session={session} pluginContext={{}} mode="summary" reportSummary={(s) => reportSummary(s)} />,
    );
    expect(reportSummary).toHaveBeenCalledTimes(2);
    expect(reportSummary).toHaveBeenLastCalledWith({ count: 2, noun: "subagents" });
  });

  it("starts no ticking timer (no DOM, no elapsed)", () => {
    subagents = mapOf(sub({ id: "a1", startedAt: NOW }));
    renderGroup("summary");
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// See change: show-background-subagents-in-dock (groups 3–4, design D3, D4).
// ---------------------------------------------------------------------------
const { BackgroundSubagentDockGroup, SubagentDockRow, DOCK_STOP_BUTTON_CLASS } = await import("../SubagentDockGroup.js");
const stopStore = await import("../subagentStop.js");
const { act, fireEvent } = await import("@testing-library/react");
const { readFileSync } = await import("node:fs");
const { fileURLToPath } = await import("node:url");
const { dirname, join } = await import("node:path");

type BgState = SubagentState & { background?: true };
const bgSub = (over: Partial<SubagentState> & { id: string }): BgState => ({ ...sub(over), background: true });

function renderBoth(mode: "summary" | "rows") {
  const fg = vi.fn();
  const bg = vi.fn();
  const view = render(
    <>
      <SubagentDockGroup session={session} pluginContext={{}} mode={mode} reportSummary={fg} />
      <BackgroundSubagentDockGroup session={session} pluginContext={{}} mode={mode} reportSummary={bg} />
    </>,
  );
  return { ...view, fg, bg };
}

describe("foreground + background groups — summary counts (#E4)", () => {
  it.each([
    [0, null, null],
    [1, { count: 1, noun: "subagent" }, { count: 1, noun: "background subagent" }],
    [2, { count: 2, noun: "subagents" }, { count: 2, noun: "background subagents" }],
  ])("%i of each kind", (n, fgExpected, bgExpected) => {
    const states: SubagentState[] = [];
    for (let i = 0; i < n; i++) states.push(sub({ id: `f${i}` }), bgSub({ id: `b${i}` }));
    subagents = mapOf(...states);
    const { fg, bg } = renderBoth("summary");
    expect(fg).toHaveBeenLastCalledWith(fgExpected);
    expect(bg).toHaveBeenLastCalledWith(bgExpected);
  });

  it("a background subagent failed by the session-end heal leaves the group (#X2)", () => {
    subagents = mapOf(bgSub({ id: "docs-writer", status: "failed", error: "parent session ended", healedBy: "session_ended" }));
    const { bg } = renderBoth("summary");
    expect(bg).toHaveBeenLastCalledWith(null);
  });
});

describe("foreground + background groups — rows (#E5)", () => {
  it("each live subagent sits in exactly one group; terminal ones in neither", () => {
    subagents = mapOf(
      sub({ id: "fg-run", displayName: "fg-run", startedAt: NOW - 1000, entries: [{ kind: "text", text: "secret step", ts: 1 }] }),
      bgSub({ id: "bg-run", displayName: "bg-run", startedAt: NOW - 2000 }),
      bgSub({ id: "bg-new", displayName: "bg-new", status: "created" }),
      bgSub({ id: "bg-done", displayName: "bg-done", status: "completed" }),
      sub({ id: "fg-fail", displayName: "fg-fail", status: "failed" }),
    );
    const fgView = render(<SubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    const fgTitles = fgView.getAllByTestId("composer-dock-row-title").map((e) => e.textContent);
    expect(fgTitles).toEqual(["fg-run"]);
    expect(fgView.getByTestId("composer-dock-row-meta").textContent).toBe("Explore · 1 step");
    expect(fgView.container.textContent).not.toContain("secret step");
    fgView.unmount();
    const bgView = render(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    const bgTitles = bgView.getAllByTestId("roster-row-title").map((e) => e.textContent);
    expect(bgTitles).toEqual(["bg-run", "bg-new"]);
    expect(bgView.getAllByTestId("background-dock-row")).toHaveLength(2);
    const details = bgView.getAllByTestId("roster-row-detail").map((e) => e.textContent);
    // Background rows drop `type · N steps` (dock-background-roster-rows D2): running shows the task, waiting reads `pending`.
    expect(details).toEqual(["Map the repo", "Map the repo · pending"]);
    expect(bgView.container.textContent).not.toMatch(/steps?\b/);
    expect(bgView.getAllByTestId("background-dock-row-elapsed")).toHaveLength(1);
    // Open is a link once started; disabled while waiting.
    expect(bgView.getAllByRole("link", { name: /Open subagent/ })).toHaveLength(1);
    expect((bgView.getByRole("button", { name: /Open subagent bg-new/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

function renderRow(s: SubagentState) {
  return render(<SubagentDockRow sessionId="s1" sub={s} />);
}

describe("dock row Stop — visibility (#E6) and older producer (#X4)", () => {
  const statuses = ["created", "running", "completed", "failed", "stopped"] as const;
  const stoppables = [true, false, undefined] as const;
  const cells = statuses.flatMap((status) => stoppables.map((stoppable) => [status, stoppable] as const));
  it.each(cells)("status %s × stoppable %s", (status, stoppable) => {
    renderRow(sub({ id: "x", status, ...(stoppable === undefined ? {} : { stoppable }) }));
    const stop = screen.queryByRole("button", { name: /Stop subagent|Remove subagent/ });
    const expected = (status === "created" || status === "running") && stoppable === true;
    expect(Boolean(stop)).toBe(expected);
    expect(screen.getByRole("link", { name: /Open subagent/ })).toBeTruthy();
  });

  it("#X4 without `stoppable`: Open is the only action and nothing posts", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      renderRow(sub({ id: "x", displayName: "old" }));
      expect(screen.queryAllByRole("button")).toHaveLength(0);
      fireEvent.click(screen.getByRole("link", { name: /Open subagent old/ }));
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("dock row Stop — wording (#E7)", () => {
  it.each([
    ["running, no queue position", { status: "running" as const }, "Stop subagent docs-writer"],
    ["running, queuePosition 2", { status: "running" as const, queuePosition: 2 }, "Remove subagent docs-writer from queue"],
    ["running, queuePosition 0", { status: "running" as const, queuePosition: 0 }, "Stop subagent docs-writer"],
    ["created", { status: "created" as const }, "Remove subagent docs-writer from queue"],
  ])("%s", (_label, over, name) => {
    renderRow(sub({ id: "dw", displayName: "docs-writer", stoppable: true, ...over }));
    const button = screen.getByRole("button", { name });
    expect(button.textContent).toBe("Stop");
  });
});

describe("dock row Stop — feedback (#F2, #F3)", () => {
  const dw = () => bgSub({ id: "dw", displayName: "docs-writer", stoppable: true, startedAt: NOW, entries: [{ kind: "text", text: "a", ts: 1 }] });
  beforeEach(() => stopStore.__resetSubagentStopsForTests());
  afterEach(() => vi.unstubAllGlobals());

  it("(a) Stopping… + disabled, then the row leaves on the stopped frame", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    subagents = mapOf(dw());
    const { rerender } = render(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop subagent docs-writer" }));
    });
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Stopping…");
    expect((screen.getByRole("button", { name: "Stop subagent docs-writer" }) as HTMLButtonElement).disabled).toBe(true);
    subagents = mapOf({ ...dw(), status: "stopped", stopReason: "running" });
    rerender(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    expect(screen.queryByTestId("background-dock-row")).toBeNull();
  });

  it("(b) a refused stop reads Stop failed and re-enables Stop", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ error: "nope" }), { status: 409 }));
    vi.stubGlobal("fetch", fetchSpy);
    renderRow(dw());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop subagent docs-writer" }));
    });
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("Stop failed");
    expect((screen.getByRole("button", { name: "Stop subagent docs-writer" }) as HTMLButtonElement).disabled).toBe(false);
    // Only the per-subagent route was called: never a session abort.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect((fetchSpy.mock.calls[0] as unknown[])[0]).toBe("/api/plugins/subagents/stop");
  });

  it("(c) no frame: Stopping… at 9 999 ms, Still running + enabled at 10 000 ms", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    renderRow(dw());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop subagent docs-writer" }));
    });
    act(() => vi.advanceTimersByTime(9_999));
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("Stopping…");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("Still running");
    expect((screen.getByRole("button", { name: "Stop subagent docs-writer" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("#F3 a pending stop shows on the background dock row", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    void stopStore.requestSubagentStop("s1", "dw");
    subagents = mapOf(dw());
    render(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Stopping…");
  });
});

describe("summary-mode terminal clear (#F4)", () => {
  beforeEach(() => {
    stopStore.__resetSubagentStopsForTests();
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
  });
  afterEach(() => vi.unstubAllGlobals());

  const phaseOf = (agentId: string) => {
    let phase: string | undefined;
    function Probe() {
      phase = stopStore.useSubagentStopState("s1", agentId)?.phase;
      return null;
    }
    render(<Probe />).unmount();
    return phase;
  };

  it("(a) only the terminal background subagent's entry is cleared", () => {
    void stopStore.requestSubagentStop("s1", "C094");
    void stopStore.requestSubagentStop("s1", "dw");
    subagents = mapOf(sub({ id: "C094", stoppable: true }), bgSub({ id: "dw", stoppable: true }));
    const { rerender } = renderBoth("summary");
    expect(phaseOf("dw")).toBe("pending");
    subagents = mapOf(sub({ id: "C094", stoppable: true }), bgSub({ id: "dw", status: "stopped", stoppable: true }));
    rerender(
      <>
        <SubagentDockGroup session={session} pluginContext={{}} mode="summary" reportSummary={vi.fn()} />
        <BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="summary" reportSummary={vi.fn()} />
      </>,
    );
    expect(phaseOf("dw")).toBeUndefined();
    expect(phaseOf("C094")).toBe("pending");
  });

  it("(b) unmounting rows mode with both still running clears nothing", () => {
    void stopStore.requestSubagentStop("s1", "C094");
    void stopStore.requestSubagentStop("s1", "dw");
    subagents = mapOf(sub({ id: "C094", stoppable: true }), bgSub({ id: "dw", stoppable: true }));
    renderBoth("rows").unmount();
    expect(phaseOf("dw")).toBe("pending");
    expect(phaseOf("C094")).toBe("pending");
  });
});

describe("Stop button classes match the shell's Kill button (4.8)", () => {
  it("copies ACTION_BUTTON + KILL_BUTTON from ProcessesLaneBody.tsx verbatim", () => {
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../../client/src/components/chat/ProcessesLaneBody.tsx"),
      "utf8",
    );
    const action = /const ACTION_BUTTON =\s*"([^"]+)";/.exec(src)?.[1];
    const kill = /const KILL_BUTTON = `\$\{ACTION_BUTTON\} ([^`]+)`;/.exec(src)?.[1];
    expect(action).toBeTruthy();
    expect(kill).toBeTruthy();
    expect(DOCK_STOP_BUTTON_CLASS).toBe(`${action} ${kill}`);
    renderRow(sub({ id: "dw", displayName: "docs-writer", stoppable: true }));
    expect(screen.getByRole("button", { name: "Stop subagent docs-writer" }).className).toBe(DOCK_STOP_BUTTON_CLASS);
  });
});

// ---------------------------------------------------------------------------
// Ghost rows cleared by the session's stop answer (test-plan #F1, #F2, #X1 client half).
// See change: fix-background-subagent-ghost-rows.
// ---------------------------------------------------------------------------
const { toolRowFinalizers } = await import("../toolRowFinalizer.js");

describe("ghost row cleared by the stop answer (#F1, #F2, #X1)", () => {
  const dw = () => bgSub({ id: "dw", displayName: "docs-writer", stoppable: true, startedAt: NOW });
  /** Reduce `subagent_stop_result {phase:"unknown"}` through the real finalizer into the mocked map. */
  const reduceUnknownAnswer = () => {
    const state = { pluginState: subagentSlot(new Map(subagents)), messages: [], toolCalls: new Map() };
    const next = toolRowFinalizers[0].onSessionEvent!(state, {
      eventType: "subagent_stop_result",
      timestamp: NOW + 1,
      data: { agentId: "dw", outcome: "ignored", phase: "unknown", answeredAt: NOW },
    })!;
    subagents = subagentsOf(next);
  };
  const both = () => (
    <>
      <BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="summary" reportSummary={vi.fn()} />
      <BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />
    </>
  );
  const stopPhase = () => {
    let phase: string | undefined;
    function Probe() {
      phase = stopStore.useSubagentStopState("s1", "dw")?.phase;
      return null;
    }
    render(<Probe />).unmount();
    return phase;
  };
  beforeEach(() => {
    stopStore.__resetSubagentStopsForTests();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("#F1 a pending stop: the unknown answer removes the row and clears the stop", async () => {
    subagents = mapOf(dw());
    const { rerender } = render(both());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop subagent docs-writer" }));
    });
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Stopping…");
    reduceUnknownAnswer();
    rerender(both());
    expect(screen.queryByTestId("background-dock-row")).toBeNull();
    expect(screen.queryByText("Stopping…")).toBeNull();
    expect(screen.queryByText("Still running")).toBeNull();
    expect(stopPhase()).toBeUndefined();
  });

  it("#F2 after Still running, a late unknown answer still removes the row", async () => {
    subagents = mapOf(dw());
    const { rerender } = render(both());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop subagent docs-writer" }));
    });
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Still running");
    reduceUnknownAnswer();
    rerender(both());
    expect(screen.queryByTestId("background-dock-row")).toBeNull();
  });

  it("#X1 no answer (producer 0.7.0): Stopping… then Still running, exactly as today", async () => {
    subagents = mapOf(dw());
    render(both());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop subagent docs-writer" }));
    });
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Stopping…");
    act(() => vi.advanceTimersByTime(10_000));
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Still running");
    expect(screen.getByTestId("background-dock-row")).toBeTruthy();
  });
});

// See change: move-subagents-to-plugin (tasks 9.7, 9.8; test-plan #E31, #E32).
describe("SubagentDockGroup — row from a started frame only", () => {
  const reduceStarted = (data: Record<string, unknown>) => {
    const out = sessionEventReducer.reduce({ pluginState: subagentSlot(new Map())}, { eventType: "subagent_started", timestamp: NOW, data });
    return subagentsOf(out) as ReadonlyMap<string, SubagentState>;
  };

  it("shows the producer's type, task and name with no created frame (#E31)", () => {
    subagents = reduceStarted({
      id: "a1",
      details: { subagentType: "batch-applier-b", description: "Apply nav-waits-in-rules", displayName: "batch-applier-b" },
    });
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-title").textContent).toBe("batch-applier-b");
    expect(screen.getByTestId("composer-dock-row-detail").textContent).toBe("Apply nav-waits-in-rules");
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("batch-applier-b");
    expect(document.body.textContent).not.toMatch(/unknown/i);
  });

  it("meta reads `type · N steps` once steps arrive (#E31)", () => {
    const base = reduceStarted({ id: "a1", details: { subagentType: "batch-applier-b", displayName: "batch-applier-b" } });
    const withSteps = new Map(base);
    withSteps.set("a1", { ...base.get("a1")!, entries: [{ kind: "text", text: "a", ts: 1 }, { kind: "text", text: "b", ts: 2 }] });
    subagents = withSteps;
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-meta").textContent).toBe("batch-applier-b · 2 steps");
  });

  it("no type anywhere: shows displayName, else the short id, never unknown (#E32)", () => {
    subagents = reduceStarted({ id: "a1", details: { displayName: "my-agent" } });
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-title").textContent).toBe("my-agent");
    cleanup();
    subagents = reduceStarted({ id: "abcdef123456" });
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-title").textContent).toBe("abcdef12");
    expect(document.body.textContent).not.toMatch(/unknown/i);
  });

  it("a legacy row whose type is the literal `unknown` still shows the name, else the short id (#E32)", () => {
    subagents = mapOf(sub({ id: "abcdef123456", type: "unknown", description: "" }));
    renderGroup("rows");
    expect(screen.getByTestId("composer-dock-row-title").textContent).toBe("abcdef12");
    expect(document.body.textContent).not.toMatch(/unknown/i);
  });
});

// ---------------------------------------------------------------------------
// Background dock rows use the roster row + dock-owned controls.
// See change: dock-background-roster-rows (test-plan #E1–#E8, #E10–#E16, #X1, #X2, #F1; D1–D7).
// ---------------------------------------------------------------------------
const { RosterRow } = await import("../RosterRow.js");
const { DOCK_ACTION_TARGETS, formatDockElapsed } = await import("../DockRosterRow.js");
const { within } = await import("@testing-library/react");

function renderBg(mode: "summary" | "rows" = "rows", reportSummary = vi.fn()) {
  const view = render(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode={mode} reportSummary={reportSummary} />);
  return { ...view, reportSummary };
}
const bgRows = () => screen.getAllByTestId("background-dock-row");
const asked = (over: Partial<SubagentState> & { id: string }, asking: Record<string, unknown>): BgState =>
  ({ ...bgSub(over), asking }) as BgState;

describe("background dock row — content (#E1–#E6)", () => {
  beforeEach(() => stopStore.__resetSubagentStopsForTests());

  it("#E1 running: compact roster row, elapsed and Stop beside it, no steps", () => {
    subagents = mapOf({
      ...bgSub({
        id: "a1",
        type: "docs-writer",
        description: "Write docs",
        stoppable: true,
        startedAt: NOW - 600_000,
        liveBlock: { blockId: 1, kind: "text", text: "tick", end: 4, gap: false },
        entries: [{ kind: "text", text: "a", ts: 1 }, { kind: "text", text: "b", ts: 2 }],
      }),
      backgroundId: "bg-c07e5d",
      runStartedAt: NOW - 180_000,
    } as BgState);
    renderBg();
    const row = screen.getByTestId("background-dock-row");
    expect(row.getAttribute("data-state")).toBe("running");
    const r = within(row);
    expect(r.getByTestId("roster-row").getAttribute("data-compact")).toBe("true");
    expect(r.getByTestId("roster-row-title").textContent).toBe("docs-writer");
    expect(row.querySelector("[data-roster-id]")?.textContent).toBe("bg-c07e5d");
    expect(r.getByTestId("roster-pill").textContent).toContain("Running");
    expect(r.getByTestId("roster-row-detail").textContent).toBe("Write docs · tick");
    expect(r.getByTestId("roster-open").getAttribute("href")).toBe("/session/s1/subagent/a1");
    expect(r.getByTestId("background-dock-row-elapsed").textContent).toBe("3m 00s");
    expect(r.getByRole("button", { name: "Stop subagent docs-writer" }).textContent).toBe("Stop");
    expect(row.textContent).not.toMatch(/·\s*\d+ steps?/);
  });

  it("#E2 queued with a position: Queued pill, #1 in queue, Open disabled Waiting for a slot, no elapsed", () => {
    subagents = mapOf(bgSub({ id: "e1", type: "Explore", status: "running", queuePosition: 1, startedAt: NOW - 5_000, stoppable: true }));
    renderBg();
    const r = within(screen.getByTestId("background-dock-row"));
    expect(r.getByTestId("roster-pill").textContent).toContain("Queued");
    expect(r.getByTestId("roster-row-detail").textContent).toBe("Map the repo · #1 in queue");
    const open = r.getByTestId("roster-open-disabled") as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    expect(open.title).toBe("Waiting for a slot");
    expect(open.getAttribute("aria-label")).toBe("Open subagent Explore: Waiting for a slot");
    expect(r.queryByTestId("background-dock-row-elapsed")).toBeNull();
    expect(r.getByRole("button", { name: "Remove subagent Explore from queue" }).textContent).toBe("Stop");
  });

  it("#E3 created without a queue position: pending, no elapsed, Open disabled", () => {
    subagents = mapOf(bgSub({ id: "c1", status: "created", startedAt: NOW - 5_000 }));
    renderBg();
    const r = within(screen.getByTestId("background-dock-row"));
    expect(r.getByTestId("roster-row-detail").textContent).toMatch(/· pending$/);
    expect(r.queryByTestId("background-dock-row-elapsed")).toBeNull();
    expect(r.getByTestId("roster-open-disabled").getAttribute("title")).toBe("Waiting for a slot");
  });

  it("#E4 asking: full row, Asking pill, callout with id and question, controls after the row", () => {
    subagents = mapOf(
      asked({ id: "au", displayName: "audit", stoppable: true, startedAt: NOW - 60_000 }, { questionId: "q-2", question: "Include tests/fixtures in scope?" }),
    );
    renderBg();
    const row = screen.getByTestId("background-dock-row");
    const r = within(row);
    expect(row.getAttribute("data-state")).toBe("asking");
    expect(r.getByTestId("roster-row").getAttribute("data-compact")).toBeNull();
    expect(r.getByTestId("roster-pill").textContent).toContain("Asking");
    expect(r.getByTestId("roster-question").textContent).toContain("Asks the parent · q-2");
    expect(row.querySelector("[data-roster-question]")?.textContent).toBe("Include tests/fixtures in scope?");
    const rosterRow = r.getByTestId("roster-row");
    const controls = r.getByTestId("background-dock-row-controls");
    expect(rosterRow.compareDocumentPosition(controls) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(controls).getByTestId("background-dock-row-elapsed").textContent).toBe("1m 00s");
    expect(within(controls).getByRole("button", { name: "Stop subagent audit" })).toBeTruthy();
  });

  it("#E5 question id first, text later: header only, then the text", () => {
    subagents = mapOf(asked({ id: "au", displayName: "audit" }, { questionId: "q-2" }));
    const { rerender } = renderBg();
    expect(screen.getByTestId("roster-question").textContent).toContain("Asks the parent · q-2");
    expect(document.querySelector("[data-roster-question]")).toBeNull();
    expect(screen.queryByTestId("background-dock-row-question-toggle")).toBeNull();
    subagents = mapOf(asked({ id: "au", displayName: "audit" }, { questionId: "q-2", question: "Scope?" }));
    rerender(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    expect(document.querySelector("[data-roster-question]")?.textContent).toBe("Scope?");
  });

  it("#E6 bg- id absent until linked, then shown", () => {
    subagents = mapOf(bgSub({ id: "u1", displayName: "unlinked" }));
    const { rerender } = renderBg();
    expect(screen.getByTestId("background-dock-row")).toBeTruthy();
    expect(document.querySelector("[data-roster-id]")).toBeNull();
    subagents = mapOf({ ...bgSub({ id: "u1", displayName: "unlinked" }), backgroundId: "bg-1" } as BgState);
    rerender(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    expect(document.querySelector("[data-roster-id]")?.textContent).toBe("bg-1");
  });
});

describe("background dock row — Stop and Open (#E7, #E8)", () => {
  it("#E7 Stop exactly on stoppable rows, named for queue removal or stop", () => {
    const states = [
      bgSub({ id: "q-t", displayName: "q-t", status: "created", stoppable: true }),
      bgSub({ id: "q-f", displayName: "q-f", status: "created", stoppable: false }),
      bgSub({ id: "r-t", displayName: "r-t", stoppable: true }),
      bgSub({ id: "r-f", displayName: "r-f", stoppable: false }),
      asked({ id: "a-t", displayName: "a-t", stoppable: true }, { questionId: "q1" }),
      asked({ id: "a-f", displayName: "a-f", stoppable: false }, { questionId: "q2" }),
    ];
    subagents = mapOf(...states);
    renderBg();
    const stops = screen.getAllByRole("button", { name: /^(Stop subagent|Remove subagent)/ }).map((b) => b.getAttribute("aria-label"));
    expect(stops.sort()).toEqual(["Remove subagent q-t from queue", "Stop subagent a-t", "Stop subagent r-t"]);
  });

  it("#E8 a shared bg- id disables Open; a unique one links to the row's own agent", () => {
    subagents = mapOf(
      { ...bgSub({ id: "a1", displayName: "one" }), backgroundId: "bg-99" } as BgState,
      { ...bgSub({ id: "a2", displayName: "two" }), backgroundId: "bg-99" } as BgState,
    );
    const shared = renderBg();
    const disabled = screen.getAllByTestId("roster-open-disabled");
    expect(disabled).toHaveLength(2);
    for (const d of disabled) expect(d.getAttribute("title")).toBe("Not loaded in this view");
    shared.unmount();
    subagents = mapOf(
      { ...bgSub({ id: "a1", displayName: "one" }), backgroundId: "bg-98" } as BgState,
      { ...bgSub({ id: "a2", displayName: "two" }), backgroundId: "bg-99" } as BgState,
    );
    renderBg();
    expect(screen.getAllByTestId("roster-open").map((a) => a.getAttribute("href"))).toEqual([
      "/session/s1/subagent/a1",
      "/session/s1/subagent/a2",
    ]);
  });
});

describe("background dock row — source pins (#E10, #E11) @structural-pin copies of private ComposerDockRow constants", () => {
  const hostSrc = () =>
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../../dashboard-plugin-runtime/src/ComposerDockRow.tsx"), "utf8");
  const pluginSrc = () => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../DockRosterRow.tsx"), "utf8");
  const quoted = (src: string, name: string) => {
    const body = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\]\\.join`).exec(src)?.[1] ?? "";
    return [...body.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  };
  const fnBody = (src: string, name: string) =>
    new RegExp(`function ${name}\\(ms: number\\): string \\{([\\s\\S]*?)\\n\\}`).exec(src)?.[1]?.trim();

  it("#E10 DOCK_ACTION_TARGETS equals ComposerDockRow's ACTION_TARGETS and sits on every row", () => {
    const host = quoted(hostSrc(), "ACTION_TARGETS");
    expect(host.length).toBeGreaterThan(0);
    expect(quoted(pluginSrc(), "DOCK_ACTION_TARGETS")).toEqual(host);
    expect(DOCK_ACTION_TARGETS).toBe(host.join(" "));
    const mutated = pluginSrc().replace("[&_a]:min-h-6", "[&_a]:min-h-5");
    expect(quoted(mutated, "DOCK_ACTION_TARGETS")).not.toEqual(host);
    subagents = mapOf(bgSub({ id: "r1" }), asked({ id: "a1" }, { questionId: "q" }));
    renderBg();
    const targetClasses = host.join(" ").split(" ");
    for (const row of bgRows()) for (const c of targetClasses) expect(row.classList.contains(c), c).toBe(true);
  });

  it("#E11 formatDockElapsed is ComposerDockRow's formatElapsed", () => {
    const host = fnBody(hostSrc(), "formatElapsed");
    expect(host).toBeTruthy();
    expect(fnBody(pluginSrc(), "formatDockElapsed")).toBe(host);
    expect(fnBody(pluginSrc().replace("padStart(2", "padStart(3"), "formatDockElapsed")).not.toBe(host);
    expect([0, 59_999, 60_000, 3_599_999, 3_600_000].map(formatDockElapsed)).toEqual(["0s", "59s", "1m 00s", "59m 59s", "1h 00m"]);
  });
});

describe("background dock group — summary, foreground, pinning (#E12–#E14)", () => {
  it.each([
    [0, null],
    [1, { count: 1, noun: "background subagent" }],
    [3, { count: 3, noun: "background subagents" }],
  ])("#E12 %i live → %o, no DOM", (n, expected) => {
    subagents = mapOf(...Array.from({ length: n }, (_, i) => bgSub({ id: `b${i}` })));
    const { container, reportSummary } = renderBg("summary");
    expect(reportSummary).toHaveBeenLastCalledWith(expected);
    expect(container.innerHTML).toBe("");
  });

  it("#E13 foreground keeps the dock row; background uses the roster row", () => {
    subagents = mapOf(
      sub({ id: "f1", type: "general-purpose", stoppable: true, startedAt: NOW, entries: [{ kind: "text", text: "a", ts: 1 }, { kind: "text", text: "b", ts: 2 }] }),
      bgSub({ id: "b1", displayName: "bg-one" }),
    );
    const { container } = renderBoth("rows");
    const fg = screen.getByTestId("composer-dock-row");
    expect(within(fg).getByTestId("composer-dock-row-meta").textContent).toBe("general-purpose · 2 steps");
    expect(within(fg).getByRole("button", { name: "Stop subagent general-purpose" })).toBeTruthy();
    expect(within(fg).getByRole("link", { name: /Open subagent general-purpose/ })).toBeTruthy();
    const bg = screen.getByTestId("background-dock-row");
    expect(within(bg).getByTestId("roster-row-title").textContent).toBe("bg-one");
    expect(bg.contains(fg)).toBe(false);
    expect(container.querySelectorAll("[data-testid=composer-dock-row]")).toHaveLength(1);
  });

  it("#E14 asking rows first, inside a wrapper pinned from md up", () => {
    subagents = mapOf(
      bgSub({ id: "r1", displayName: "r1" }),
      bgSub({ id: "r2", displayName: "r2" }),
      asked({ id: "ask", displayName: "ask" }, { questionId: "q1" }),
      bgSub({ id: "r3", displayName: "r3" }),
    );
    const { container } = renderBg();
    expect(screen.getAllByTestId("roster-row-title").map((e) => e.textContent)).toEqual(["ask", "r1", "r2", "r3"]);
    const pinned = container.firstElementChild as HTMLElement;
    expect(pinned.getAttribute("data-testid")).toBe("background-asking-pinned");
    expect(within(pinned).getByText("ask")).toBeTruthy();
    for (const c of ["md:sticky", "md:top-0", "md:z-[1]", "bg-[var(--bg-secondary)]"]) expect(pinned.classList.contains(c), c).toBe(true);
    expect(pinned.classList.contains("sticky")).toBe(false);
  });
});

describe("background dock row — phone hooks (#E15)", () => {
  it("RosterRow exposes the hooks; the dock wrapper styles them; chat rows are unstyled", () => {
    subagents = mapOf(
      { ...bgSub({ id: "r1", displayName: "runner" }), backgroundId: "bg-r1" } as BgState,
      asked({ id: "a1", displayName: "asker" }, { questionId: "q1", question: "Why?" }),
    );
    renderBg();
    expect(document.querySelectorAll("[data-roster-id]").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("[data-roster-title]")).toHaveLength(2);
    expect(document.querySelector("[data-roster-question]")?.textContent).toBe("Why?");
    for (const row of bgRows()) {
      for (const c of [
        "max-md:[&_[data-roster-id]]:hidden",
        "[&_[data-roster-title]]:min-w-0",
        "[&_[data-roster-title]]:shrink",
        "[&_[data-roster-title]]:truncate",
        "[&_[data-roster-id]]:min-w-0",
        "[&_[data-roster-id]]:shrink",
        "[&_[data-roster-id]]:truncate",
      ])
        expect(row.classList.contains(c), c).toBe(true);
    }
    cleanup();
    const chat = render(<RosterRow sessionId="s1" view={{ key: "k", title: "chat", bgId: "bg-c", state: "running" }} compact />);
    const row = chat.getByTestId("roster-row");
    expect(row.className).toBe("flex min-w-0 items-center gap-2 px-1.5 py-1 text-xs");
    expect(row.querySelector("[data-roster-title]")?.className).toBe("min-w-0 max-w-[40%] truncate font-medium text-[var(--text-primary)]");
    expect(row.querySelector("[data-roster-id]")?.className).toBe("shrink-0 font-mono text-[11px] text-[var(--text-tertiary)]");
  });
});

describe("background dock row — stop feedback (#X1)", () => {
  beforeEach(() => stopStore.__resetSubagentStopsForTests());
  afterEach(() => vi.unstubAllGlobals());

  it("pending shows Stopping… with Stop disabled; a refusal shows Stop failed", async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((res) => (answer = res))));
    subagents = mapOf(bgSub({ id: "dw", displayName: "docs-writer", stoppable: true, startedAt: NOW }));
    renderBg();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop subagent docs-writer" }));
    });
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Stopping…");
    expect((screen.getByRole("button", { name: "Stop subagent docs-writer" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      answer(new Response(JSON.stringify({ error: "nope" }), { status: 409 }));
    });
    expect(screen.getByTestId("background-dock-row-stop-feedback").textContent).toBe("Stop failed");
    expect((screen.getByRole("button", { name: "Stop subagent docs-writer" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("background dock row — phone question toggle (#F1, #X2)", () => {
  let scroll = 20;
  const client = 40;
  const proto = HTMLElement.prototype;
  const saved = {
    scroll: Object.getOwnPropertyDescriptor(proto, "scrollHeight"),
    client: Object.getOwnPropertyDescriptor(proto, "clientHeight"),
  };
  beforeEach(() => {
    Object.defineProperty(proto, "scrollHeight", { configurable: true, get: () => scroll });
    Object.defineProperty(proto, "clientHeight", { configurable: true, get: () => client });
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("max-width"), media: q, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    if (saved.scroll) Object.defineProperty(proto, "scrollHeight", saved.scroll);
    else delete (proto as unknown as Record<string, unknown>).scrollHeight;
    if (saved.client) Object.defineProperty(proto, "clientHeight", saved.client);
    else delete (proto as unknown as Record<string, unknown>).clientHeight;
    vi.unstubAllGlobals();
  });
  const askingWith = (question: string) => mapOf(asked({ id: "dw", displayName: "docs-writer" }, { questionId: "q", question }));
  const CLAMP = "max-md:[&_[data-roster-question]]:line-clamp-2";
  const toggle = () => screen.queryByTestId("background-dock-row-question-toggle");

  it("#F1 fits: no toggle; overflow: toggle expands and collapses; a text change re-measures", () => {
    scroll = 20;
    subagents = askingWith("short");
    const { rerender } = renderBg();
    expect(toggle()).toBeNull();
    scroll = 80;
    subagents = askingWith("a much longer question that wraps past two lines on a phone");
    rerender(<BackgroundSubagentDockGroup session={session} pluginContext={{}} mode="rows" reportSummary={vi.fn()} />);
    const row = screen.getByTestId("background-dock-row");
    expect(toggle()?.textContent).toBe("Show full question");
    expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
    expect(row.classList.contains(CLAMP)).toBe(true);
    fireEvent.click(toggle()!);
    expect(toggle()?.textContent).toBe("Show less");
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(row.classList.contains(CLAMP)).toBe(false);
    fireEvent.click(toggle()!);
    expect(toggle()?.textContent).toBe("Show full question");
    expect(row.classList.contains(CLAMP)).toBe(true);
  });

  it("#X2 without ResizeObserver: no throw, the toggle still appears", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    scroll = 80;
    subagents = askingWith("a long question");
    expect(() => renderBg()).not.toThrow();
    expect(toggle()?.textContent).toBe("Show full question");
  });
});
