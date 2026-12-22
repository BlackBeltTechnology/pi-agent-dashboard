/**
 * Reduce-equivalence gate for the reduced live stream (change:
 * reduce-live-stream-bandwidth, D2/D4): the CLIENT reducer must reach the same
 * state from the frames a declared socket receives as from the raw stream, at
 * every event that is not a streaming snapshot. Same cross-package pattern as
 * `collapse-snapshot-runs-equivalence.test.ts`.
 *
 * If this file ever fails, the delivery rule is wrong — not the test.
 */
import type { EventMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import { isTextSnapshot } from "@blackbelt-technology/pi-dashboard-shared/collapse-snapshot-runs.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInitialState, reduceEvent } from "../../../client/src/lib/chat/event-reducer.js";
import { createLiveDelivery, HOLD_WINDOW_MS } from "../pairing/live-delivery.js";
import type { StoredEvent } from "../persistence/memory-event-store.js";
import { REPLAY_FIXTURES, StreamBuilder } from "./fixtures/replay-streams.js";

type Content = Array<Record<string, unknown>>;
const assistant = (content: Content) => ({ role: "assistant", content });

/** An update shaped like pi's: `message` plus the duplicated `partial`. */
function update(b: StreamBuilder, type: string, content: Content, extra: Record<string, unknown> = {}): void {
  const message = assistant(content);
  b.push("message_update", { message, assistantMessageEvent: { type, ...extra, partial: message } });
}

function textThenTool(): StoredEvent[] {
  const b = new StreamBuilder();
  b.push("message_start", { message: assistant([]) });
  for (const t of ["Re", "Read", "Reading"]) update(b, "text_delta", [{ type: "text", text: t }], { delta: "x" });
  const call = { type: "toolCall", id: "c1", name: "read", arguments: { path: "a" } };
  const done = [{ type: "text", text: "Reading" }, call];
  for (let i = 0; i < 3; i++) update(b, "toolcall_delta", done, { delta: "{" });
  b.push("tool_execution_start", { toolCallId: "c1", toolName: "read", args: { path: "a" } });
  b.push("tool_execution_end", { toolCallId: "c1", toolName: "read", result: "ok" });
  b.push("message_end", { message: assistant(done), entryId: "a1" });
  return b.build();
}

function thinkingThenText(): StoredEvent[] {
  const b = new StreamBuilder();
  b.push("message_start", { message: assistant([]) });
  update(b, "thinking_start", [{ type: "thinking", thinking: "" }]);
  update(b, "thinking_delta", [{ type: "thinking", thinking: "hm" }], { delta: "hm" });
  update(b, "text_delta", [{ type: "thinking", thinking: "hm" }, { type: "text", text: "A" }], { delta: "A" });
  update(b, "text_delta", [{ type: "thinking", thinking: "hm" }, { type: "text", text: "AB" }], { delta: "B" });
  update(b, "thinking_delta", [{ type: "thinking", thinking: "hm more" }, { type: "text", text: "AB" }], { delta: " more" });
  update(b, "thinking_end", [{ type: "thinking", thinking: "hm more" }, { type: "text", text: "AB" }], { content: "hm more" });
  update(b, "text_delta", [{ type: "thinking", thinking: "hm more" }, { type: "text", text: "ABC" }], { delta: "C" });
  b.push("message_end", {
    message: assistant([{ type: "thinking", thinking: "hm more" }, { type: "text", text: "ABC" }]),
    entryId: "a1",
  });
  return b.build();
}

/** pi puts `partial` on every assistant update; the shared fixtures omit it. */
function withPartial(events: StoredEvent[]): StoredEvent[] {
  return events.map((e) => {
    const ame = e.event.data?.assistantMessageEvent as Record<string, unknown> | undefined;
    if (e.event.eventType !== "message_update" || !ame) return e;
    return { ...e, event: { ...e.event, data: { ...e.event.data, assistantMessageEvent: { ...ame, partial: e.event.data.message } } } };
  });
}

const STREAMS: Record<string, () => StoredEvent[]> = {
  ...Object.fromEntries(Object.entries(REPLAY_FIXTURES).map(([name, make]) => [name, () => withPartial(make())])),
  textThenTool,
  thinkingThenText,
};

describe("reduced live stream reduces like the raw one", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  for (const [name, make] of Object.entries(STREAMS)) {
    for (const visible of [[], ["s"]]) {
      it(`${name}, ${visible.length === 0 ? "hidden" : "visible"}`, () => {
        const raw = make();
        let received = createInitialState();
        const seqs: number[] = [];
        const delivery = createLiveDelivery<object>((_ws, f: EventMessage) => {
          seqs.push(f.seq);
          received = reduceEvent(received, f.event);
        });
        const ws = {};
        delivery.declare(ws, visible);
        let full = createInitialState();
        for (const { seq, event } of raw) {
          full = reduceEvent(full, event);
          delivery.deliver(ws, { type: "event", sessionId: "s", seq, event });
          if (!isTextSnapshot(event)) expect(received).toEqual(full);
        }
        vi.advanceTimersByTime(HOLD_WINDOW_MS);
        expect(received).toEqual(full);
        expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
        if (visible.length > 0) expect(seqs).toHaveLength(raw.length);
      });
    }
  }
});
