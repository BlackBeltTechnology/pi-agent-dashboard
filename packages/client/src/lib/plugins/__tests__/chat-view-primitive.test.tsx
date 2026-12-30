/**
 * E31 — `ui:chat-view` renders the live chat of a session from the shell event
 * stream; `readOnly` hides the composer. See change: decouple-plugins-from-core.
 */

import fs from "node:fs";
import path from "node:path";
import { publishSessionEvents, UiPrimitiveProvider, useUiPrimitive } from "@blackbelt-technology/dashboard-plugin-runtime";
import { PluginContextProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetSessionEventsStoreForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { UI_PRIMITIVE_KEYS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";
import { DISPLAY_PRESETS } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import type { DashboardEvent, DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EmbedProviders } from "../../../chat-embed/EmbedProviders.js";
import { addInteractiveRequest, createInitialState, reduceEvent, type SessionState } from "../../chat/event-reducer.js";
import { LiveSessionStatesProvider } from "../../session/LiveSessionStatesContext.js";
import { visibleTranscriptIds } from "../../session/visible-transcripts.js";
import { DisplayPrefsProvider } from "../../state/DisplayPrefsContext.js";
import { createHostPrimitiveRegistry } from "../host-primitives.js";

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

const userMsg = (n: number, text: string) =>
  ({
    seq: n,
    timestamp: n,
    eventType: "message_start",
    data: { message: { role: "user", content: [{ type: "text", text }] } },
  }) as unknown as DashboardEvent;

function Plugin({ readOnly }: { readOnly?: boolean }) {
  const ChatView = useUiPrimitive(UI_PRIMITIVE_KEYS.chatView);
  return <ChatView sessionId="s1" readOnly={readOnly} />;
}

/** The primitive loads on demand: resolves once the chat is on screen. */
async function mount(readOnly?: boolean) {
  const registry = createHostPrimitiveRegistry();
  render(
    <UiPrimitiveProvider value={registry}>
      <EmbedProviders apiBase="">
        <PluginContextProvider>
          <div style={{ height: 400 }}>
            <Plugin readOnly={readOnly} />
          </div>
        </PluginContextProvider>
      </EmbedProviders>
    </UiPrimitiveProvider>,
  );
  await screen.findByTestId("ui-chat-view");
}

describe("ui:chat-view", () => {
  // See change: reduce-live-stream-bandwidth (D5).
  it("registers its session as an on-screen transcript while mounted", async () => {
    await mount(true);
    expect(visibleTranscriptIds()).toEqual(["s1"]);
    cleanup();
    expect(visibleTranscriptIds()).toEqual([]);
  });

  beforeEach(() => {
    __resetSessionEventsStoreForTests();
    publishSessionEvents("s1", [userMsg(1, "hello from s1"), userMsg(2, "second line")]);
  });
  afterEach(() => {
    cleanup();
    __resetSessionEventsStoreForTests();
  });

  it("renders the session's messages and a composer when not read-only", async () => {
    await mount(false);
    expect(screen.getByTestId("ui-chat-view")).toBeTruthy();
    expect(screen.getAllByRole("textbox").length).toBe(1);
    expect(document.body.textContent).toContain("hello from s1");
  });

  it("renders the same messages with NO composer when readOnly", async () => {
    await mount(true);
    expect(screen.queryAllByRole("textbox").length).toBe(0);
    expect(document.body.textContent).toContain("hello from s1");
  });

  it("folds events appended later (incremental) without losing earlier rows", async () => {
    await mount(true);
    act(() => publishSessionEvents("s1", [userMsg(3, "third line")]));
    expect(document.body.textContent).toContain("hello from s1");
    expect(document.body.textContent).toContain("third line");
  });

  // Change: bound-client-session-memory (test-plan #F2). The store collapses
  // superseded text snapshots at message end, replacing the array prefix; the
  // fold must refold, not double-apply, and match the raw reduction.
  it("a collapsing message end refolds to the raw stream's chat with no duplicate assistant row", async () => {
    await mount(true);
    let seq = 10;
    const ev = (eventType: string, data: Record<string, unknown>) =>
      ({ seq: ++seq, timestamp: seq, eventType, data }) as unknown as DashboardEvent;
    const assistant = (content: unknown[]) => ({ role: "assistant", content });
    const call = { type: "toolCall", id: "c1", name: "read", arguments: {} };
    const raw: DashboardEvent[] = [
      ev("message_start", { message: assistant([]) }),
      ...["ALPHA", "ALPHA one two"].map((t) => ev("message_update", { message: assistant([{ type: "text", text: t }]) })),
      ev("tool_execution_start", { toolCallId: "c1", toolName: "read", args: {} }),
      ev("tool_execution_end", { toolCallId: "c1", toolName: "read", result: "ok" }),
      // One snapshot removed + one end appended: the length stays equal, so only
      // a prefix-identity check notices the replaced array.
      ...["OMEGA end"].map((t) =>
        ev("message_update", { message: assistant([{ type: "text", text: "ALPHA one two" }, call, { type: "text", text: t }]) }),
      ),
      ev("message_end", { message: assistant([{ type: "text", text: "ALPHA one two" }, call, { type: "text", text: "OMEGA end" }]) }),
    ];
    for (const e of raw) act(() => publishSessionEvents("s1", [e]));
    const expected = [userMsg(1, "hello from s1"), userMsg(2, "second line"), ...raw].reduce(
      (s, e) => reduceEvent(s, e),
      createInitialState(),
    );
    const text = document.body.textContent ?? "";
    const count = (needle: string) => text.split(needle).length - 1;
    const assistantRows = expected.messages.filter((m) => m.role === "assistant");
    expect(assistantRows.length).toBeGreaterThan(0);
    for (const row of assistantRows) expect(count(String(row.content))).toBe(1);
    expect(count("ALPHA one two")).toBe(1);
    expect(count("OMEGA end")).toBe(1);
  });

  // Change: agent-teams-docked-panel. A plugin pane shows a session that is not selected.
  describe("a session that is not the selected one", () => {
    const send = vi.fn();
    const respondToUi = vi.fn();
    beforeEach(() => {
      send.mockClear();
      respondToUi.mockClear();
    });
    const mountLive = async (state: SessionState) => {
      const view = render(
        <UiPrimitiveProvider value={createHostPrimitiveRegistry()}>
          <EmbedProviders apiBase="">
            <PluginContextProvider send={send} selectedSessionId="other">
              <LiveSessionStatesProvider value={{ states: new Map([["s1", state]]), respondToUi }}>
                <div style={{ height: 400 }}>
                  <Plugin />
                </div>
              </LiveSessionStatesProvider>
            </PluginContextProvider>
          </EmbedProviders>
        </UiPrimitiveProvider>,
      );
      await screen.findByTestId("ui-chat-view");
      return view;
    };

    it("shows the shell's own state, which holds rows the event stream does not carry", async () => {
      const state = [userMsg(1, "only the shell knows this")].reduce((s, e) => reduceEvent(s, e), createInitialState());
      await mountLive(state);
      expect(document.body.textContent).toContain("only the shell knows this");
      expect(document.body.textContent).not.toContain("hello from s1");
    });

    it("a streaming session can be stopped, and only that session is aborted", async () => {
      await mountLive({ ...createInitialState(), status: "streaming", isStreaming: true });
      fireEvent.click(screen.getByRole("button", { name: /stop/i }));
      expect(send).toHaveBeenCalledWith({ type: "abort", sessionId: "s1" });
    });

    it("answers an open question in that session", async () => {
      await mountLive(addInteractiveRequest(createInitialState(), "r1", "confirm", { title: "Proceed?" }));
      fireEvent.click(await screen.findByRole("button", { name: /^yes|allow|confirm$/i }));
      expect(respondToUi).toHaveBeenCalledWith("s1", "r1", expect.anything(), undefined);
    });

    it("the unsent text survives an unmount (another pane tab was activated)", async () => {
      const first = await mountLive(createInitialState());
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "half a thought" } });
      first.unmount();
      await mountLive(createInitialState());
      expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("half a thought");
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
    });
  });

  // Change: keep-last-tool-call-open (test-plan #F26). A process that dies mid-turn leaves the state
  // "streaming"; only the session record says it ended, so this host must pass that on.
  it("Keep last: the held tool group folds when the session dies during the turn", async () => {
    let ts = 100;
    const state = (
      [
        ["agent_start", {}],
        ["message_start", { message: { role: "user", content: [{ type: "text", text: "go" }] } }],
        ["tool_execution_start", { toolCallId: "c1", toolName: "read", args: { path: "/a" } }],
        ["tool_execution_end", { toolCallId: "c1", toolName: "read", result: "ok", isError: false }],
      ] as const
    ).reduce(
      (s, [eventType, data]) => reduceEvent(s, { eventType, timestamp: ts++, data } as unknown as DashboardEvent, { isLive: true }),
      createInitialState(),
    );
    expect(state.status).toBe("streaming");
    const prefs = {
      global: { ...DISPLAY_PRESETS.standard, keepLastToolGroupOpen: true },
      getSessionOverride: () => undefined,
    };
    const registry = createHostPrimitiveRegistry();
    const live = { states: new Map([["s1", state]]), respondToUi: vi.fn() };
    const ui = (status: DashboardSession["status"]) => (
      <UiPrimitiveProvider value={registry}>
        <EmbedProviders apiBase="">
          <DisplayPrefsProvider value={prefs}>
            <PluginContextProvider sessions={[{ id: "s1", status } as DashboardSession]}>
              <LiveSessionStatesProvider value={live}>
                <Plugin />
              </LiveSessionStatesProvider>
            </PluginContextProvider>
          </DisplayPrefsProvider>
        </EmbedProviders>
      </UiPrimitiveProvider>
    );
    const view = render(ui("streaming"));
    await screen.findByTestId("tool-burst-group");
    expect(screen.queryByTestId("tool-burst-body")).not.toBeNull();
    view.rerender(ui("ended"));
    expect(screen.getByTestId("tool-burst-group")).toBeTruthy();
    expect(screen.queryByTestId("tool-burst-body")).toBeNull();
  });

  /** @structural-pin the primitive must never mount a second UiPrimitiveProvider (spec: self-providing primitive) */
  it("mounts no second UiPrimitiveProvider (source pin; behaviour pinned in dashboard-plugin-runtime ui-primitive-registry.test)", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../chat-view-primitive.tsx"), "utf-8");
    expect(src.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/<UiPrimitiveProvider/);
  });
});
