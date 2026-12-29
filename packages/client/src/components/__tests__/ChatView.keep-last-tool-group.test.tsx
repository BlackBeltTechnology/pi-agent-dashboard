/**
 * Keep last: the newest tool group of the running turn stays open.
 * Rendered ChatView driven by session state changes.
 * See change: keep-last-tool-call-open (test-plan F1–F12, F14, F17, F26–F29, E4, E5, E7).
 */
import {
  DISPLAY_PRESETS,
  type DisplayPrefs,
  type PartialDisplayPrefs,
} from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileProvider } from "../../hooks/useMobile.js";
import { type ChatMessage, createInitialState, reduceEvent, type SessionState } from "../../lib/chat/event-reducer.js";
import { DisplayPrefsProvider } from "../../lib/state/DisplayPrefsContext.js";
import { ChatView } from "../chat/ChatView.js";
import { ThemeProvider } from "../settings/ThemeProvider.js";

let mobile = false;
let clock = 1000;
// The fold / toggle memory is module-level and keyed by session, so every test uses its own session.
let sessionNo = 0;
let sessionId = "";

beforeEach(() => {
  mobile = false;
  clock = 1000;
  sessionId = `keep-${++sessionNo}`;
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: mobile && !query.includes("prefers-"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});
afterEach(cleanup);

// ── session state ─────────────────────────────────────────────────────────────
type Step = (s: SessionState) => SessionState;
const ev = (eventType: string, data: Record<string, unknown> = {}): Step => (s) =>
  reduceEvent(s, { eventType, timestamp: clock++, data } as DashboardEvent, { isLive: true });
const row = (partial: Partial<ChatMessage> & Pick<ChatMessage, "role" | "content">): Step => (s) => ({
  ...s,
  messages: [...s.messages, { id: `row-${clock}`, timestamp: clock++, ...partial } as ChatMessage],
});
const runStart = ev("agent_start");
const settle: Step = (s) => play([ev("agent_end", { messages: [] }), ev("agent_settled")], s);
const start = (id: string, toolName = "read", args: Record<string, unknown> = { path: `/${id}` }) =>
  ev("tool_execution_start", { toolCallId: id, toolName, args });
const end = (id: string, toolName = "read") =>
  ev("tool_execution_end", { toolCallId: id, toolName, result: `output-${id}`, isError: false });
const call = (id: string, toolName = "read", args?: Record<string, unknown>): Step => (s) =>
  play([start(id, toolName, args ?? { path: `/${id}` }), end(id, toolName)], s);
const text = (content: string) => row({ role: "assistant", content });
const user = (content: string) => row({ role: "user", content });
function play(steps: Step[], from: SessionState = createInitialState()): SessionState {
  return steps.reduce((s, step) => step(s), from);
}

// ── view ──────────────────────────────────────────────────────────────────────
const KEEP: Partial<DisplayPrefs> = { keepLastToolGroupOpen: true };
interface ViewOpts {
  prefs?: Partial<DisplayPrefs>;
  override?: PartialDisplayPrefs;
  sessionEnded?: boolean;
}
function mount(initial: SessionState, opts: ViewOpts = {}) {
  let state = initial;
  let current = { prefs: KEEP, ...opts };
  const ui = (sid: string, s: SessionState) => (
    <MobileProvider>
      <ThemeProvider>
        <DisplayPrefsProvider
          value={{
            global: { ...DISPLAY_PRESETS.standard, ...current.prefs },
            getSessionOverride: (id) => (id === sessionId ? current.override : undefined),
          }}
        >
          <ChatView
            sessionId={sid}
            state={s}
            sessionEnded={current.sessionEnded}
            toolContext={{ sessionId: sid }}
            onRespondToUi={vi.fn()}
          />
        </DisplayPrefsProvider>
      </ThemeProvider>
    </MobileProvider>
  );
  const r = render(ui(sessionId, state));
  const groups = () => [...r.container.querySelectorAll<HTMLElement>('[data-testid="tool-burst-group"]')];
  return {
    ...r,
    play(...steps: Step[]) {
      state = play(steps, state);
      r.rerender(ui(sessionId, state));
    },
    set(next: ViewOpts) {
      current = { ...current, ...next };
      r.rerender(ui(sessionId, state));
    },
    /** Unmount and remount every row while ChatView stays mounted (what leaving the virtualized window does). */
    remountRows() {
      r.rerender(ui("other-session", createInitialState()));
      expect(groups()).toHaveLength(0);
      r.rerender(ui(sessionId, state));
    },
    state: () => state,
    groups,
    /** One entry per tool group: is its body shown? */
    open: () => groups().map((g) => g.querySelector('[data-testid="tool-burst-body"]') !== null),
    header: (i = 0) => groups()[i].querySelector<HTMLElement>('[data-testid="tool-burst-header"]') as HTMLElement,
    text: () => r.container.textContent ?? "",
  };
}

describe("Keep last: the newest tool group stays open during the turn", () => {
  it("F1: body stays through the finish and following text, and folds when the turn settles", () => {
    const v = mount(play([runStart, user("go"), start("a")]));
    expect(v.open()).toEqual([true]);
    v.play(end("a"));
    expect(v.open()).toEqual([true]);
    v.play(text("explaining"));
    expect(v.open()).toEqual([true]);
    v.play(settle);
    expect(v.open()).toEqual([false]);
  });

  it("Auto folds the group when its last call finishes", () => {
    const v = mount(play([runStart, user("go"), start("a")]), { prefs: {} });
    expect(v.open()).toEqual([true]);
    v.play(end("a"));
    expect(v.open()).toEqual([false]);
  });

  it("F2: a call first rendered already finished is held", () => {
    const v = mount(play([runStart, user("go")]));
    v.play(call("a"));
    expect(v.open()).toEqual([true]);
  });

  it("F3: the next group releases the previous one", () => {
    const v = mount(play([runStart, user("go"), call("a")]));
    v.play(text("now run it"), start("b", "bash", { command: "ls" }));
    expect(v.open()).toEqual([false, true]);
  });

  it("F4: a new run does not reopen the last group, before or after its user row", () => {
    const v = mount(play([runStart, user("go"), call("a"), settle]));
    expect(v.open()).toEqual([false]);
    v.play(runStart);
    expect(v.state().status).toBe("streaming");
    expect(v.open()).toEqual([false]);
    v.play(ev("message_start", { message: { role: "user", content: [{ type: "text", text: "again" }] } }));
    expect(v.text()).toContain("again");
    expect(v.open()).toEqual([false]);
  });

  it("F5: a steering user row releases the group", () => {
    const v = mount(play([runStart, user("go"), call("a")]));
    expect(v.open()).toEqual([true]);
    v.play(user("rather do this"));
    expect(v.open()).toEqual([false]);
  });

  it("a user row the chat hides as retried still separates turns", () => {
    const v = mount(play([call("a"), ev("agent_start", { synthetic: true })]));
    expect(v.state().runId).toBeUndefined();
    expect(v.open()).toEqual([true]);
    v.play(row({ role: "user", content: "go", retriedFrom: "u1" }));
    expect(v.open()).toEqual([false]);
  });

  it("F6: a tool call hidden for the session does not release the group", () => {
    const v = mount(play([runStart, user("go"), call("a")]), { override: { toolCalls: { bash: false } } });
    v.play(text("next"), start("b", "bash", { command: "ls" }));
    expect(v.open()).toEqual([true]);
  });

  it("F7: an ask_user call and its question card do not release the group", () => {
    const v = mount(play([runStart, user("go"), call("a"), text("one question")]));
    v.play(start("q", "ask_user", { method: "confirm", title: "Sure?" }));
    expect(v.open()[0]).toBe(true);
    v.play(
      row({
        role: "interactiveUi",
        content: "confirm",
        toolCallId: "q",
        args: { requestId: "r1", method: "confirm", params: { title: "Sure?" }, status: "pending" },
      }),
    );
    expect(v.text()).toContain("Sure?");
    expect(v.open()).toEqual([true]);
  });

  it("F8: a synthetic agent_start (reconnect during the turn) keeps the group", () => {
    const v = mount(play([runStart, user("go"), call("a")]));
    const run = v.state().runId;
    v.play(ev("agent_start", { synthetic: true }));
    expect(v.state().runId).toBe(run);
    expect(v.open()).toEqual([true]);
  });

  it("F9: a backfilled older run never matches the running one", () => {
    const older = play([runStart, call("old")]);
    const newer = play([runStart]);
    const v = mount({ ...newer, messages: [...older.messages.map((m) => ({ ...m, id: "tool-1" })), ...newer.messages] });
    expect(v.state().status).toBe("streaming");
    expect(v.open()).toEqual([false]);
  });

  it("F11: opening a session in the middle of a turn shows the finished group open", () => {
    expect(mount(play([runStart, user("go"), call("a"), call("b", "bash", { command: "ls" })])).open()).toEqual([true]);
  });

  it("F12: a held group that merges into one ×N row is folded", () => {
    const poll = { command: "curl x" };
    const v = mount(play([runStart, user("go"), call("a", "bash", poll), call("b", "bash", poll)]));
    expect(v.open()).toEqual([true]);
    v.play(call("c", "bash", poll));
    expect(v.open()).toEqual([]);
    expect(v.getByTestId("collapsed-group").textContent).toContain("×3");
    expect(v.container.querySelectorAll('[data-testid="tool-call-step"]')).toHaveLength(0);
  });

  it("F26: the group folds when the session ends without finishing the turn", () => {
    const v = mount(play([runStart, user("go"), call("a")]));
    expect(v.open()).toEqual([true]);
    v.set({ sessionEnded: true });
    expect(v.state().status).toBe("streaming");
    expect(v.open()).toEqual([false]);
  });

  it.each([
    ["state T1 + row T1", 1, 1, true],
    ["state T2 + row T1", 2, 1, false],
    ["state T2 + row unknown", 2, undefined, false],
    ["state unknown + row T1", undefined, 1, true],
  ] as const)("F28: %s", (_name, stateRun, rowRun, held) => {
    const s = play([runStart, call("a")]);
    const v = mount({ ...s, runId: stateRun, messages: s.messages.map((m) => ({ ...m, runId: rowRun })) });
    expect(v.open()).toEqual([held]);
  });

  it("E4: 8 visible members are held, 9 are not", () => {
    const calls = (n: number) => Array.from({ length: n }, (_, i) => call(`c${i}`));
    expect(mount(play([runStart, user("go"), ...calls(8)])).open()).toEqual([true]);
    cleanup();
    const v = mount(play([runStart, user("go"), ...calls(9)]));
    expect(v.open()).toEqual([false]);
    expect(v.header().textContent).toContain("9 tool calls");
  });

  it("E5: nothing is held on a mobile viewport", () => {
    mobile = true;
    expect(mount(play([runStart, user("go"), call("a")])).open()).toEqual([false]);
  });

  it("E7: Folded wins when both booleans are true", () => {
    const v = mount(play([runStart, user("go"), start("a")]), {
      prefs: { keepLastToolGroupOpen: true, toolGroupDefaultCollapsed: true },
    });
    expect(v.open()).toEqual([false]);
    v.play(end("a"));
    expect(v.open()).toEqual([false]);
  });

  it("F17: reasoning inside a held group stays open until the turn ends", () => {
    const v = mount(
      play([
        runStart,
        user("go"),
        row({ role: "thinking", content: "live reasoning", streamedLive: true, startedAt: 1, duration: 1 }),
        start("a"),
      ]),
      { prefs: { ...KEEP, reasoning: true, keepReasoningOpenUntilTurnEnds: true } },
    );
    expect(v.text()).toContain("live reasoning");
    v.play(end("a"));
    expect(v.text()).toContain("live reasoning");
    v.play(settle);
    expect(v.open()).toEqual([false]);
  });
});

describe("Keep last: a manual fold wins for the rest of the turn", () => {
  it("F10: folded while running, after a remount, and when another call joins", () => {
    const v = mount(play([runStart, user("go"), start("a")]));
    fireEvent.click(v.header());
    expect(v.open()).toEqual([false]);
    v.remountRows();
    expect(v.open()).toEqual([false]);
    v.play(end("a"), start("b"));
    expect(v.open()).toEqual([false]);
    v.play(end("b"));
    expect(v.open()).toEqual([false]);
  });

  it("a fold survives switching which tool types are shown", () => {
    const v = mount(play([runStart, user("go"), call("a"), call("b", "bash", { command: "ls" })]), {
      override: { toolCalls: { bash: false } },
    });
    fireEvent.click(v.header());
    expect(v.open()).toEqual([false]);
    v.set({ override: { toolCalls: { read: false } } });
    expect(v.open()).toEqual([false]);
  });

  it("opening the group again forgets the fold", () => {
    const v = mount(play([runStart, user("go"), call("a")]));
    fireEvent.click(v.header());
    fireEvent.click(v.header());
    expect(v.open()).toEqual([true]);
    v.remountRows();
    expect(v.open()).toEqual([true]);
  });

  it("F27: survives a ChatView remount; a new run without a user row starts fresh", () => {
    const first = mount(play([runStart, user("go"), call("a")]));
    fireEvent.click(first.header());
    const state = first.state();
    first.unmount();
    const v = mount(state);
    expect(v.open()).toEqual([false]);
    v.play(settle, runStart, start("b"));
    expect(v.groups()).toHaveLength(1);
    expect(v.open()).toEqual([true]);
  });

  it("a new run starts fresh for a group that stayed mounted, and can be folded again", () => {
    const v = mount(play([runStart, user("go"), call("a")]));
    fireEvent.click(v.header());
    v.play(settle, runStart, start("b"));
    expect(v.open()).toEqual([true]);
    fireEvent.click(v.header());
    expect(v.open()).toEqual([false]);
  });

  it("a fold survives a reconnect that loses the run marker", () => {
    const v = mount(play([runStart, user("go"), call("a")]));
    fireEvent.click(v.header());
    v.play((s) => ({ ...s, runId: undefined, messages: s.messages.map((m) => ({ ...m, runId: undefined })) }));
    v.remountRows();
    expect(v.open()).toEqual([false]);
  });
});

describe("Open last: a toggled row keeps the user's choice", () => {
  const prefs = { ...KEEP, openLastToolCall: true };
  const rowHeader = (v: ReturnType<typeof mount>, i: number) =>
    v.container.querySelectorAll('[data-testid="tool-call-step"]')[i].querySelector("button") as HTMLElement;

  it("F14: one click hides the opened output, also after the row remounts", () => {
    const v = mount(play([runStart, user("go"), call("a")]), { prefs });
    expect(v.text()).toContain("output-a");
    fireEvent.click(rowHeader(v, 0));
    expect(v.text()).not.toContain("output-a");
    v.remountRows();
    expect(v.open()).toEqual([true]);
    expect(v.text()).not.toContain("output-a");
  });

  it("F29: a row folded and reopened stays open after a remount and a newer finish", () => {
    const v = mount(play([runStart, user("go"), call("a")]), { prefs });
    fireEvent.click(rowHeader(v, 0));
    fireEvent.click(rowHeader(v, 0));
    expect(v.text()).toContain("output-a");
    v.remountRows();
    expect(v.text()).toContain("output-a");
    v.play(call("b"));
    expect(v.text()).toContain("output-b");
    expect(v.text()).toContain("output-a");
  });
});
