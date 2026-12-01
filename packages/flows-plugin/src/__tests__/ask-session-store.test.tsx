/**
 * Ask session hands an open question to the session's model; sent questions
 * are tracked per session (result, other request, closed upstream, no
 * confirmation, late result, survives collapse, older pi-flows).
 * test-plan #F1–#F7, #X1. See change: adopt-flow-parent-mailbox (D5).
 */
import { PluginContextProvider, publishSessionEvent } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskSessionProvider } from "../client/AskSession.js";
import { __resetAskStoreForTests, getAskSnapshot, newRequestId } from "../client/ask-session-store.js";
import { FlowQuestionBlock } from "../client/FlowQuestionBlock.js";
import type { FlowQuestionState } from "../types.js";

let seq = 0;
let sidN = 0;
const ev = (eventType: string, data: Record<string, unknown>): DashboardEvent =>
  ({ seq: ++seq, timestamp: Date.now(), eventType, data }) as unknown as DashboardEvent;

const q = (id: string): FlowQuestionState => ({ id, stepId: "implement", question: `Q ${id}?`, options: ["REST", "tRPC"] });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.setSystemTime(1_000_000);
});
afterEach(() => {
  cleanup();
  __resetAskStoreForTests();
  vi.useRealTimers();
});

type Send = (message: unknown) => void;
function mount(ids: string[], opts: { sid?: string; send?: ReturnType<typeof vi.fn<Send>> } = {}) {
  const sid = opts.sid ?? `ask-S-${++sidN}`;
  const send = opts.send ?? vi.fn<Send>();
  const utils = render(
    <PluginContextProvider send={send}>
      <AskSessionProvider sessionId={sid} openIds={ids}>
        {ids.map((id) => (
          <div key={id} data-testid={`wrap-${id}`}>
            <FlowQuestionBlock q={q(id)} now={Date.now()} />
          </div>
        ))}
      </AskSessionProvider>
    </PluginContextProvider>,
  );
  return { ...utils, sid, send };
}
const block = (id: string) => screen.getByTestId(`wrap-${id}`);
const button = (id: string) => block(id).querySelector('[data-testid="flow-question-ask"]') as HTMLButtonElement;
const note = (id: string) => block(id).querySelector('[data-testid="flow-question-note"]')?.textContent;
const asks = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map(([m]) => m as { action?: string; payload?: { questionId: string; requestId: string } }).filter((m) => m.action === "flow.ask-session");
const result = (sid: string, posted: string[], requestId: string) =>
  act(() => publishSessionEvent(sid, ev("flow_ask_session_result", { posted, requestId })));

describe("Ask session (F1)", () => {
  it("one plugin_action with questionId and a fresh requestId; button disabled", () => {
    const { send } = mount(["q-7f2"]);
    fireEvent.click(button("q-7f2"));
    const sent = asks(send);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: "plugin_action", pluginId: "flows", action: "flow.ask-session" });
    expect(sent[0].payload?.questionId).toBe("q-7f2");
    expect(sent[0].payload?.requestId).toMatch(/^a-[a-z0-9]{12}$/);
    expect(button("q-7f2").disabled).toBe(true);
  });

  it("never automatic: nothing is sent without a click", () => {
    const { send } = mount(["q-7f2"]);
    act(() => vi.advanceTimersByTime(120_000));
    expect(asks(send)).toHaveLength(0);
  });

  it("request ids are fresh", () => {
    expect(newRequestId()).not.toBe(newRequestId());
  });
});

describe("sent questions are tracked per session", () => {
  it("F2: a matching result marks the question sent", () => {
    const { send, sid } = mount(["q-7f2"]);
    fireEvent.click(button("q-7f2"));
    result(sid, ["q-7f2"], asks(send)[0].payload!.requestId);
    expect(button("q-7f2").textContent).toContain("Sent");
    expect(button("q-7f2").disabled).toBe(true);
    expect(note("q-7f2")).toBe("sent");
  });

  it("F3: another request's result changes nothing for the first", () => {
    const { send, sid } = mount(["q-7f2", "q-81a"]);
    fireEvent.click(button("q-7f2"));
    result(sid, ["q-7f2"], asks(send)[0].payload!.requestId);
    fireEvent.click(button("q-81a"));
    result(sid, ["q-81a"], asks(send)[1].payload!.requestId);
    expect(button("q-7f2").textContent).toContain("Sent");
    expect(button("q-81a").textContent).toContain("Sent");
  });

  it("F4: posted [] (closed upstream) does not mark it sent", () => {
    const { send, sid } = mount(["q-7f2"]);
    fireEvent.click(button("q-7f2"));
    result(sid, [], asks(send)[0].payload!.requestId);
    expect(getAskSnapshot(sid).sent.has("q-7f2")).toBe(false);
    expect(button("q-7f2").textContent).not.toContain("Sent");
  });

  it("F5/X1: no result → `no confirmation` at 5 s; re-enabled at 30 s; never sent", () => {
    const { sid } = mount(["q-7f2"]);
    fireEvent.click(button("q-7f2"));
    act(() => vi.advanceTimersByTime(4_999));
    expect(note("q-7f2")).toBe("unread");
    act(() => vi.advanceTimersByTime(1));
    expect(note("q-7f2")).toBe("no confirmation");
    act(() => vi.advanceTimersByTime(29_999 - 5_000));
    expect(button("q-7f2").disabled).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(button("q-7f2").disabled).toBe(false);
    expect(getAskSnapshot(sid).sent.size).toBe(0);
  });

  it("F6: a late result within 60 s counts; after 60 s it is ignored", () => {
    let m = mount(["q-7f2"]);
    fireEvent.click(button("q-7f2"));
    act(() => vi.advanceTimersByTime(20_000));
    result(m.sid, ["q-7f2"], asks(m.send)[0].payload!.requestId);
    expect(button("q-7f2").textContent).toContain("Sent");
    cleanup();
    m = mount(["q-7f2"]);
    fireEvent.click(button("q-7f2"));
    act(() => vi.advanceTimersByTime(60_001));
    result(m.sid, ["q-7f2"], asks(m.send)[0].payload!.requestId);
    expect(getAskSnapshot(m.sid).sent.has("q-7f2")).toBe(false);
  });

  it("F7: survives unmount and remount of the cards", () => {
    const first = mount(["q-7f2"]);
    fireEvent.click(button("q-7f2"));
    result(first.sid, ["q-7f2"], asks(first.send)[0].payload!.requestId);
    first.unmount();
    mount(["q-7f2"], { sid: first.sid });
    expect(button("q-7f2").textContent).toContain("Sent");
  });

  it("closed questions are pruned; a session with no open question is dropped", () => {
    const m = mount(["q-7f2", "q-81a"]);
    fireEvent.click(button("q-7f2"));
    result(m.sid, ["q-7f2"], asks(m.send)[0].payload!.requestId);
    fireEvent.click(button("q-81a"));
    m.rerender(
      <PluginContextProvider send={m.send}>
        <AskSessionProvider sessionId={m.sid} openIds={["q-81a"]} />
      </PluginContextProvider>,
    );
    expect(getAskSnapshot(m.sid).sent.has("q-7f2")).toBe(false);
    expect(getAskSnapshot(m.sid).phase.has("q-81a")).toBe(true);
    m.rerender(
      <PluginContextProvider send={m.send}>
        <AskSessionProvider sessionId={m.sid} openIds={[]} />
      </PluginContextProvider>,
    );
    expect(getAskSnapshot(m.sid).phase.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
