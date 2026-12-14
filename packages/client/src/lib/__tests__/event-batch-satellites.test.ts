/**
 * Consolidated event tiny satellite tests (merged from 10 files).
 */
import { createInitialState, EVICTED_SENTINEL_BODY, reduceEvent, type SessionState, synthesizeEvictedEnd, truncateOutputForDisplay } from "../chat/event-reducer.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";

describe("event-reducer-empty-actionable-notice", () => {
/**
 * empty_actionable_surface → non-error notice on SessionState.
 *
 * The bridge guard forwards `empty_actionable_surface` when a turn returned
 * only reasoning. The reducer sets `state.notice` (distinct from `lastError`)
 * and clears it on the next `agent_start`.
 *
 * See change: fix-gemini-subagent-silent-tool-schema-failure.
 */


function applyEvents(events: DashboardEvent[]): SessionState {
  return events.reduce((s, e) => reduceEvent(s, e), createInitialState());
}

const surface = (message?: string): DashboardEvent => ({
  eventType: "empty_actionable_surface",
  timestamp: 100,
  data: message ? { message } : {},
});

describe("empty_actionable_surface reducer arm", () => {
  it("sets a non-error notice, not lastError", () => {
    const s = applyEvents([surface("model returned only reasoning, no answer")]);
    expect(s.notice).toEqual({ message: "model returned only reasoning, no answer", timestamp: 100 });
    expect(s.lastError).toBeUndefined();
  });

  it("falls back to a default message when none is provided", () => {
    const s = applyEvents([surface()]);
    expect(s.notice?.message).toBe("model returned only reasoning, no answer");
  });

  it("clears the notice on the next agent_start", () => {
    const s = applyEvents([
      surface("only reasoning"),
      { eventType: "agent_start", timestamp: 200, data: {} },
    ]);
    expect(s.notice).toBeUndefined();
  });
});
});

describe("event-reducer-image-truncated", () => {
/**
 * A rescued row: the server's over-ceiling image-bytes rescue blanked the
 * base64 and marked the block `imageTruncated`. Unlike a two-phase placeholder
 * it carries NO `attachmentId` — the rescue only ever fires for blocks the fit
 * declined (animated GIF, unfittable mime, no fit worker), which are exactly
 * the blocks `prepareEventForIngest` never stamped an id on. The block must
 * still reach `images` so the row shows an "image unavailable" slot instead of
 * silently pretending the user attached nothing.
 * See change: fix-pasted-image-message-vanishes.
 */
function rescuedRow(block: Record<string, unknown>): DashboardEvent {
  return {
    eventType: "message_start",
    timestamp: 1,
    data: {
      message: {
        role: "user",
        content: [{ type: "text", text: "here is the screenshot" }, block],
      },
    },
  };
}

const userMsg = (s: ReturnType<typeof createInitialState>) =>
  s.messages.filter((m) => m.role === "user");

describe("rescued (imageTruncated) image blocks", () => {
  it("flat-shape rescued block renders as a failed attachment slot", () => {
    const state = reduceEvent(
      createInitialState(),
      rescuedRow({ type: "image", data: "", mimeType: "image/png", imageTruncated: true }),
    );
    const msgs = userMsg(state);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].content).toBe("here is the screenshot");
    expect(msgs[0].images).toHaveLength(1);
    expect(msgs[0].images![0].mimeType).toBe("image/png");
    expect(msgs[0].images![0].data).toBe("");
    // "failed" is the state ChatView already renders as "image unavailable";
    // the bytes are gone for good, so the slot must not stay pending forever.
    expect(msgs[0].images![0].attachmentState).toBe("failed");
  });

  it("nested-shape rescued block renders as a failed attachment slot", () => {
    const state = reduceEvent(
      createInitialState(),
      rescuedRow({
        type: "image",
        source: { type: "base64", media_type: "image/png", data: "" },
        imageTruncated: true,
      }),
    );
    const img = userMsg(state)[0].images![0];
    expect(img.mimeType).toBe("image/png");
    expect(img.attachmentState).toBe("failed");
  });

  it("a two-phase pending placeholder is NOT downgraded to failed", () => {
    const state = reduceEvent(
      createInitialState(),
      rescuedRow({
        type: "image",
        data: "",
        mimeType: "image/png",
        attachmentId: "a".repeat(64),
        attachmentState: "pending",
      }),
    );
    expect(userMsg(state)[0].images![0].attachmentState).toBe("pending");
  });

  it("a truncated block with no mime is still not renderable", () => {
    const state = reduceEvent(
      createInitialState(),
      rescuedRow({ type: "image", data: "", imageTruncated: true }),
    );
    expect(userMsg(state)[0].images).toBeUndefined();
  });
});
});

describe("event-reducer-skill-stamp", () => {
/**
 * See change: render-skill-invocations-collapsibly.
 *
 * Verifies that the event-reducer's `message_start` handler stamps a `skill`
 * field on user messages whose persisted content is a `<skill>` envelope, and
 * leaves `skill` undefined for plain user messages. The raw `content` field
 * MUST remain the unmodified expanded string in both cases (so existing
 * "copy as markdown" semantics are preserved).
 */

function userMsgEvent(content: string): DashboardEvent {
  return {
    eventType: "message_start",
    timestamp: 1777032001000,
    data: {
      message: { role: "user", content: [{ type: "text", text: content }] },
    },
  } as DashboardEvent;
}

describe("event-reducer message_start: skill-block stamping", () => {
  it("stamps `skill` for a wrapped user message", () => {
    const wrapped =
      `<skill name="openspec-explore" location="/abs/SKILL.md">\nReferences are relative to /abs.\n\nbody line\nmore body\n</skill>\n\ncontinue with X`;
    const state = reduceEvent(createInitialState(), userMsgEvent(wrapped));
    const last = state.messages[state.messages.length - 1];
    expect(last.role).toBe("user");
    expect(last.skill).toBeDefined();
    expect(last.skill!.name).toBe("openspec-explore");
    expect(last.skill!.args).toBe("continue with X");
    expect(last.skill!.condensed).toBe("/skill:openspec-explore continue with X");
    // Body is the user-visible body (preamble stripped)
    expect(last.skill!.body).toBe("body line\nmore body");
    // Raw content is preserved unchanged for copy-as-markdown
    expect(last.content).toBe(wrapped);
  });

  it("leaves `skill` undefined for plain user messages", () => {
    const state = reduceEvent(createInitialState(), userMsgEvent("Hello world"));
    const last = state.messages[state.messages.length - 1];
    expect(last.role).toBe("user");
    expect(last.skill).toBeUndefined();
    expect(last.content).toBe("Hello world");
  });

  it("preserves images alongside the skill stamp", () => {
    const wrapped = `<skill name="foo" location="/p">\nbody\n</skill>\n\nfoo`;
    const event: DashboardEvent = {
      eventType: "message_start",
      timestamp: 1,
      data: {
        message: {
          role: "user",
          content: [
            { type: "text", text: wrapped },
            { type: "image", data: "fake-base64", mimeType: "image/png" },
          ],
        },
      },
    } as DashboardEvent;
    const state = reduceEvent(createInitialState(), event);
    const last = state.messages[state.messages.length - 1];
    expect(last.skill).toBeDefined();
    expect(last.skill!.name).toBe("foo");
    expect(last.images).toHaveLength(1);
    expect(last.images![0].mimeType).toBe("image/png");
  });

  it("string-content (non-array) shape also stamps skill when wrapped", () => {
    const wrapped = `<skill name="bar" location="/p">\nb\n</skill>`;
    const event: DashboardEvent = {
      eventType: "message_start",
      timestamp: 1,
      data: { message: { role: "user", content: wrapped } },
    } as DashboardEvent;
    const state = reduceEvent(createInitialState(), event);
    const last = state.messages[state.messages.length - 1];
    expect(last.skill).toBeDefined();
    expect(last.skill!.name).toBe("bar");
    expect(last.skill!.args).toBeUndefined();
    expect(last.skill!.condensed).toBe("/skill:bar");
  });
});
});

describe("event-reducer-truncation", () => {
/**
 * Tool-result truncation for display (pi 0.73 bash streaming UX).
 *
 * truncateOutputForDisplay keeps the LAST N lines (default 200) and prepends
 * a `«N earlier lines hidden»` marker; short output is untouched. Verified
 * both directly and through the reducer's tool_execution_update /
 * tool_execution_end arms.
 *
 * See change: adopt-pi-071-072-073-features (C.1).
 */

function lines(n: number, prefix = "L"): string {
  return Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`).join("\n");
}
function applyEvents(events: DashboardEvent[]): SessionState {
  return events.reduce((s, e) => reduceEvent(s, e), createInitialState());
}

describe("truncateOutputForDisplay (pure helper)", () => {
  it("keeps the last 200 lines + marker for a 500-line input", () => {
    const out = truncateOutputForDisplay(lines(500));
    const outLines = out.split("\n");
    expect(outLines[0]).toBe("«300 earlier lines hidden»");
    expect(outLines).toHaveLength(201); // marker + 200 lines
    expect(outLines[1]).toBe("L301");
    expect(outLines[outLines.length - 1]).toBe("L500");
  });

  it("returns short input unchanged (no marker)", () => {
    const out = truncateOutputForDisplay(lines(10));
    expect(out).toBe(lines(10));
    expect(out.startsWith("«")).toBe(false);
  });

  it("honors a custom maxLines option", () => {
    const out = truncateOutputForDisplay(lines(50), { maxLines: 10 });
    expect(out.split("\n")[0]).toBe("«40 earlier lines hidden»");
  });
});

describe("reducer wires truncateOutputForDisplay", () => {
  it("tool_execution_update.partialResult keeps last 200 of 500", () => {
    const state = applyEvents([
      { eventType: "tool_execution_start", timestamp: 1, data: { toolCallId: "t1", toolName: "bash", args: {} } },
      { eventType: "tool_execution_update", timestamp: 2, data: { toolCallId: "t1", partialResult: lines(500) } },
    ]);
    const row = state.messages.find((m) => m.toolCallId === "t1")!;
    expect(row.result!.startsWith("«300 earlier lines hidden»")).toBe(true);
    expect(row.result!.split("\n")).toHaveLength(201);
  });

  it("structured tool_execution_update.partialResult.content keeps last 200 of 500", () => {
    const state = applyEvents([
      { eventType: "tool_execution_start", timestamp: 1, data: { toolCallId: "t3", toolName: "Agent", args: {} } },
      { eventType: "tool_execution_update", timestamp: 2, data: { toolCallId: "t3", partialResult: { content: [{ text: lines(500) }], details: { status: "running" } } } },
    ]);
    const row = state.messages.find((m) => m.toolCallId === "t3")!;
    expect(row.result!.startsWith("«300 earlier lines hidden»")).toBe(true);
    expect(row.result!.split("\n")).toHaveLength(201);
  });

  it("tool_execution_end.result keeps last 200 of 1000", () => {
    const state = applyEvents([
      { eventType: "tool_execution_start", timestamp: 1, data: { toolCallId: "t2", toolName: "bash", args: {} } },
      { eventType: "tool_execution_end", timestamp: 2, data: { toolCallId: "t2", result: lines(1000), status: "success" } },
    ]);
    const row = state.messages.find((m) => m.toolCallId === "t2")!;
    expect(row.result!.startsWith("«800 earlier lines hidden»")).toBe(true);
    expect(row.result!.split("\n")).toHaveLength(201);
  });
});
});

describe("event-reducer.batch-fold-invariant", () => {
/**
 * Design-validation (characterization) suite for change:
 * reduce-chat-render-cpu-umbrella — Phase 3 (coalesce live WS event application).
 *
 * Phase 3 batches `event` messages arriving in the same frame into ONE
 * `setSessionStates` fold instead of one `setState` per event. That is safe
 * ONLY IF moving the render boundaries never changes the resulting
 * `SessionState`. This suite pins the two reducer properties the design leans
 * on, against the REAL `reduceEvent` (live path):
 *
 *   1. FOLD SPLIT-INVARIANCE — folding a burst as one pass equals folding it
 *      as any two sub-passes. (batch boundary is irrelevant to output)
 *   2. ORDER-SENSITIVITY — applying the burst out of seq order produces a
 *      DIFFERENT state, so the coalesced fold MUST preserve seq order
 *      (design invariant: sort queued events by seq before folding).
 *
 * These are NOT tests of Phase 3 code (it does not exist yet) — they validate
 * that the existing reducer admits the batching design. If (1) ever fails,
 * frame-coalescing would silently corrupt the transcript.
 */


const LIVE = { isLive: true } as const;

/** A realistic mixed live burst: thinking, streamed text, and a tool call. */
function burst(): DashboardEvent[] {
  let ts = 1000;
  const t = () => (ts += 100);
  const am = (type: string, extra: Record<string, unknown> = {}): DashboardEvent => ({
    eventType: "message_update",
    timestamp: t(),
    data: { assistantMessageEvent: { type, ...extra } },
  });
  const text = (s: string): DashboardEvent => ({
    eventType: "message_update",
    timestamp: t(),
    data: { message: { role: "assistant", content: [{ type: "text", text: s }] } },
  });
  const tool = (eventType: string, extra: Record<string, unknown>): DashboardEvent => ({
    eventType,
    timestamp: t(),
    data: extra,
  });
  return [
    { eventType: "agent_start", timestamp: t(), data: {} },
    { eventType: "message_start", timestamp: t(), data: { message: { role: "assistant", content: [] } } },
    am("thinking_start"),
    am("thinking_delta", { delta: "let me check…" }),
    am("thinking_end"),
    text("Here is "),
    text("Here is the answer."),
    tool("tool_execution_start", { toolCallId: "c1", toolName: "read", args: { path: "a.ts" } }),
    tool("tool_execution_end", { toolCallId: "c1", toolName: "read", result: "file body" }),
    text("Done."),
    { eventType: "agent_end", timestamp: t(), data: {} },
  ];
}

/** Continuous fold (models one frame-batch). */
function foldWhole(events: DashboardEvent[]): SessionState {
  return events.reduce((s, e) => reduceEvent(s, e, LIVE), createInitialState());
}

/** Fold split at index k: two sub-folds (models two frame-batches). */
function foldSplit(events: DashboardEvent[], k: number): SessionState {
  const head = events.slice(0, k);
  const tail = events.slice(k);
  let s = head.reduce((acc, e) => reduceEvent(acc, e, LIVE), createInitialState());
  s = tail.reduce((acc, e) => reduceEvent(acc, e, LIVE), s);
  return s;
}

describe("Phase 3 design validation — reduceEvent fold invariants", () => {
  it("SPLIT-INVARIANCE: every batch boundary yields identical SessionState", () => {
    const events = burst();
    const whole = foldWhole(events);
    // Try EVERY split point — a frame boundary could fall anywhere in the burst.
    for (let k = 0; k <= events.length; k++) {
      expect(foldSplit(events, k), `split at k=${k} diverged from whole-fold`).toEqual(whole);
    }
  });

  it("DETERMINISM: two independent folds of the same burst are equal", () => {
    expect(foldWhole(burst())).toEqual(foldWhole(burst()));
  });

  it("ORDER-SENSITIVITY: out-of-order application diverges (so the fold MUST sort by seq)", () => {
    const events = burst();
    const whole = foldWhole(events);
    // Move agent_end to the front — a plausible out-of-order WS arrival.
    const misordered = [events[events.length - 1], ...events.slice(0, -1)];
    expect(foldWhole(misordered)).not.toEqual(whole);
  });
});
});

describe("event-reducer.replay-idempotency", () => {
/**
 * Regression suite for change: fix-replay-duplicates-tool-and-flushed-rows
 *
 * Reducing the same event sequence twice from `createInitialState()` MUST
 * produce equal `messages[]`. Equivalently: replaying a sequence on top
 * of itself MUST NOT double the chat. This is the unit-level proof of
 * the symptom observed on session 019de212-… where 50 tool calls
 * rendered as 14-16 copies.
 */


/**
 * Synthesize the shape of session 019de212-…'s event stream:
 * - assistant message_start
 * - some streaming text (message_update with text)
 * - tool_execution_start (triggers streamingText flush + tool row)
 * - tool_execution_end
 * - … repeat …
 * - message_end
 *
 * Several user/assistant turn pairs to mimic a real-world session.
 */
function buildSessionEvents(): DashboardEvent[] {
  const events: DashboardEvent[] = [];
  let ts = 1000;
  const next = () => (ts += 100);

  // Turn 1: user → assistant with 2 tools
  events.push({
    eventType: "message_start",
    timestamp: next(),
    data: { message: { role: "user", content: "do a thing" } },
  });
  events.push({
    eventType: "message_end",
    timestamp: next(),
    data: { entryId: "u1", message: { role: "user", content: "do a thing" } },
  });
  events.push({
    eventType: "message_start",
    timestamp: next(),
    data: { message: { role: "assistant", content: [] } },
  });
  events.push({
    eventType: "message_update",
    timestamp: next(),
    data: { message: { role: "assistant", content: [{ type: "text", text: "I'll start by listing files." }] } },
  });
  events.push({
    eventType: "tool_execution_start",
    timestamp: next(),
    data: { toolCallId: "t1", toolName: "bash", args: { command: "ls" } },
  });
  events.push({
    eventType: "tool_execution_end",
    timestamp: next(),
    data: { toolCallId: "t1", isError: false, result: "file1\nfile2" },
  });
  events.push({
    eventType: "tool_execution_start",
    timestamp: next(),
    data: { toolCallId: "t2", toolName: "bash", args: { command: "pwd" } },
  });
  events.push({
    eventType: "tool_execution_end",
    timestamp: next(),
    data: { toolCallId: "t2", isError: false, result: "/tmp" },
  });
  events.push({
    eventType: "message_end",
    timestamp: next(),
    data: {
      entryId: "a1",
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "I'll start by listing files." },
          { type: "toolCall", id: "t1" },
          { type: "toolCall", id: "t2" },
        ],
      },
    },
  });

  // Turn 2: another user → assistant with 1 tool
  events.push({
    eventType: "message_start",
    timestamp: next(),
    data: { message: { role: "user", content: "now show me the date" } },
  });
  events.push({
    eventType: "message_end",
    timestamp: next(),
    data: { entryId: "u2", message: { role: "user", content: "now show me the date" } },
  });
  events.push({
    eventType: "message_start",
    timestamp: next(),
    data: { message: { role: "assistant", content: [] } },
  });
  events.push({
    eventType: "message_update",
    timestamp: next(),
    data: { message: { role: "assistant", content: [{ type: "text", text: "Sure." }] } },
  });
  events.push({
    eventType: "tool_execution_start",
    timestamp: next(),
    data: { toolCallId: "t3", toolName: "bash", args: { command: "date" } },
  });
  events.push({
    eventType: "tool_execution_end",
    timestamp: next(),
    data: { toolCallId: "t3", isError: false, result: "Sat May 2" },
  });
  events.push({
    eventType: "message_end",
    timestamp: next(),
    data: {
      entryId: "a2",
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "Sure." },
          { type: "toolCall", id: "t3" },
        ],
      },
    },
  });

  return events;
}

describe("event-reducer replay idempotency", () => {
  it("reducing the same sequence twice from initial state produces equal messages[]", () => {
    const events = buildSessionEvents();

    const run1 = events.reduce((s, e) => reduceEvent(s, e), createInitialState());
    const run2 = events.reduce((s, e) => reduceEvent(s, e), createInitialState());

    expect(run2.messages.length).toBe(run1.messages.length);
    for (let i = 0; i < run1.messages.length; i++) {
      // Compare the structural fields; ignore identity by deep-equal of role+content+ids
      const a = run1.messages[i];
      const b = run2.messages[i];
      expect(b.id).toBe(a.id);
      expect(b.role).toBe(a.role);
      expect(b.toolCallId).toBe(a.toolCallId);
      expect(b.entryId).toBe(a.entryId);
      expect(b.content).toBe(a.content);
    }
  });

  it("replaying tool events on top of existing state does NOT duplicate toolResult rows", () => {
    // This is the in-batch defense covered by Fix B (toolResult idempotency)
    // and Fix C (stable flush row id). The full "no message[] doubling on
    // replay" contract is delivered at the WS handler layer (Fix A) where
    // event_replay resets state before reduction — see
    // useMessageHandler.replay-reset.test.tsx. Here we pin only the reducer-
    // local guarantees: tool rows and flush rows are key-stable across replay.
    const events = buildSessionEvents();

    let s = events.reduce((s, e) => reduceEvent(s, e), createInitialState());
    const toolRowsAfterFirstRun = s.messages.filter((m) => m.role === "toolResult").length;
    const flushRowsAfterFirstRun = s.messages.filter(
      (m) => m.role === "assistant" && typeof m.id === "string" && m.id.startsWith("flush-"),
    ).length;

    // Replay the same events on top — simulates the bug where event_replay
    // arrives without a state reset.
    for (const e of events) s = reduceEvent(s, e);

    expect(s.messages.filter((m) => m.role === "toolResult").length).toBe(toolRowsAfterFirstRun);
    expect(
      s.messages.filter((m) => m.role === "assistant" && typeof m.id === "string" && m.id.startsWith("flush-")).length,
    ).toBe(flushRowsAfterFirstRun);
  });
});
});

describe("event-reducer.streamed-live", () => {
/**
 * Provenance flag on `thinking` messages.
 *
 * change: reasoning-auto-collapse-timer
 *
 * A thinking message is marked `streamedLive:true` only when reduced via the
 * live path (`reduceEvent(..., { isLive: true })`). The replay path (omitting
 * opts, or passing `isLive:false`) leaves it falsy, so cold-loaded / replayed
 * reasoning never arms the auto-collapse timer.
 */


function thinkingEvents(): DashboardEvent[] {
  let ts = 1000;
  const next = () => (ts += 100);
  const mk = (type: string, extra: Record<string, unknown> = {}): DashboardEvent => ({
    eventType: "message_update",
    timestamp: next(),
    data: { assistantMessageEvent: { type, ...extra } },
  });
  return [mk("thinking_start"), mk("thinking_delta", { delta: "pondering…" }), mk("thinking_end")];
}

function reduceAll(events: DashboardEvent[], opts?: { isLive?: boolean }): SessionState {
  let s = createInitialState();
  for (const e of events) s = reduceEvent(s, e, opts);
  return s;
}

describe("thinking provenance (streamedLive)", () => {
  it("sets streamedLive:true on the live path", () => {
    const s = reduceAll(thinkingEvents(), { isLive: true });
    const thinking = s.messages.filter((m) => m.role === "thinking");
    expect(thinking).toHaveLength(1);
    expect(thinking[0].streamedLive).toBe(true);
  });

  it("leaves streamedLive falsy on the replay path (opts omitted)", () => {
    const s = reduceAll(thinkingEvents());
    const thinking = s.messages.filter((m) => m.role === "thinking");
    expect(thinking).toHaveLength(1);
    expect(thinking[0].streamedLive).toBeFalsy();
  });

  it("leaves streamedLive falsy when isLive:false", () => {
    const s = reduceAll(thinkingEvents(), { isLive: false });
    expect(s.messages.find((m) => m.role === "thinking")?.streamedLive).toBeFalsy();
  });

  it("re-replay of a historical thinking block keeps streamedLive falsy (idempotency)", () => {
    const events = thinkingEvents();
    let s = reduceAll(events); // replay
    // Re-replay the same batch on top (reconnect delta without reset).
    for (const e of events) s = reduceEvent(s, e);
    const thinking = s.messages.filter((m) => m.role === "thinking");
    for (const m of thinking) expect(m.streamedLive).toBeFalsy();
  });

  it("streamingThinkingCollapsed forces streamedLive:false even on the live path", () => {
    const [start, delta, end] = thinkingEvents();
    let s = createInitialState();
    s = reduceEvent(s, start, { isLive: true });
    s = reduceEvent(s, delta, { isLive: true });
    // User collapsed the streaming block mid-stream.
    s = { ...s, streamingThinkingCollapsed: true };
    s = reduceEvent(s, end, { isLive: true });
    const thinking = s.messages.find((m) => m.role === "thinking");
    expect(thinking?.streamedLive).toBe(false);
    // Flag reset after flush.
    expect(s.streamingThinkingCollapsed).toBe(false);
  });
});
});

describe("event-reducer.stuck-tool-baseline", () => {
/**
 * Task 1.1 (Reproduce) for change: fix-stuck-tool-card-on-dropped-event.
 *
 * Baseline: when a tool's terminal `tool_execution_end` is WITHHELD (dropped
 * on the server→browser WS hop) but later events keep flowing, the reducer
 * alone leaves the tool card stuck in `running`. The reducer is stateless
 * about time — it cannot heal a missing terminal event. The heal lives one
 * layer up (useStaleToolReconcile), tested separately.
 *
 * Sequence: start(seq40), [end(41) withheld], event42, event43.
 */

describe("stuck-tool baseline: withheld tool_execution_end leaves row running", () => {
  it("tool row stays running when its end event never arrives", () => {
    const events: DashboardEvent[] = [
      // seq 40 — tool starts (running spinner appears)
      {
        eventType: "tool_execution_start",
        timestamp: 40_000,
        data: { toolCallId: "stuck-1", toolName: "Read", args: { path: "foo.ts" } },
      },
      // seq 41 — tool_execution_end WITHHELD (dropped under WS back-pressure).
      // seq 42 — a later assistant turn proves the tool actually finished
      // server-side (the model cannot emit a new turn until prior tool
      // results return), yet the browser never saw the terminal event.
      {
        eventType: "message_start",
        timestamp: 42_000,
        data: { message: { role: "assistant", content: [] } },
      },
      // seq 43 — more streaming, unrelated to the stuck tool.
      {
        eventType: "message_update",
        timestamp: 43_000,
        data: { message: { role: "assistant", content: [{ type: "text", text: "next step" }] } },
      },
    ];

    let state = createInitialState();
    for (const e of events) state = reduceEvent(state, e);

    // toolCalls map still marks it running…
    expect(state.toolCalls.get("stuck-1")?.status).toBe("running");
    // …and the rendered tool row still shows the running spinner.
    const row = state.messages.find((m) => m.toolCallId === "stuck-1");
    expect(row?.toolStatus).toBe("running");
  });

  it("the same tool flips to complete once its end event is delivered", () => {
    // Confirms the reducer path IS idempotent + keyed by toolCallId — the
    // exact path useStaleToolReconcile drives with the server's held result.
    let state = createInitialState();
    state = reduceEvent(state, {
      eventType: "tool_execution_start",
      timestamp: 40_000,
      data: { toolCallId: "stuck-1", toolName: "Read", args: { path: "foo.ts" } },
    });
    state = reduceEvent(state, {
      eventType: "tool_execution_end",
      timestamp: 41_000,
      data: { toolCallId: "stuck-1", isError: false, result: "file contents" },
    });

    expect(state.toolCalls.get("stuck-1")?.status).toBe("complete");
    const row = state.messages.find((m) => m.toolCallId === "stuck-1");
    expect(row?.toolStatus).toBe("complete");
    expect(row?.result).toBe("file contents");
  });
});

// See change: distinguish-tool-result-pending-vs-gone (test-plan E20).
describe("server-vouched eviction heal (healedBy: result_evicted)", () => {
  const started = () =>
    reduceEvent(createInitialState(), {
      eventType: "tool_execution_start",
      timestamp: 1_000,
      data: { toolCallId: "ev-1", toolName: "bash", args: { command: "sleep 60" } },
    });

  it("carries the sentinel body, isError:false and the marker", () => {
    const e = synthesizeEvictedEnd("ev-1", 5_000);
    expect(e.eventType).toBe("tool_execution_end");
    expect(e.data).toMatchObject({
      toolCallId: "ev-1",
      result: EVICTED_SENTINEL_BODY,
      isError: false,
      healedBy: "result_evicted",
    });
    expect(EVICTED_SENTINEL_BODY).toBe("result no longer available");
  });

  it("finalizes only a running row", () => {
    let state = started();
    state = reduceEvent(state, synthesizeEvictedEnd("ev-1", 5_000));
    expect(state.toolCalls.get("ev-1")?.status).toBe("complete");
    expect(state.messages.find((m) => m.toolCallId === "ev-1")?.result).toBe(EVICTED_SENTINEL_BODY);
    // Unknown row: ignored, no map mutation.
    const stray = reduceEvent(createInitialState(), synthesizeEvictedEnd("nope", 5_000));
    expect(stray.toolCalls.has("nope")).toBe(false);
  });

  it("a later real end overwrites it; a second synth is ignored", () => {
    let state = reduceEvent(started(), synthesizeEvictedEnd("ev-1", 5_000));
    const afterSecond = reduceEvent(state, synthesizeEvictedEnd("ev-1", 6_000));
    expect(afterSecond.messages.find((m) => m.toolCallId === "ev-1")?.result).toBe(EVICTED_SENTINEL_BODY);
    state = reduceEvent(state, {
      eventType: "tool_execution_end",
      timestamp: 7_000,
      data: { toolCallId: "ev-1", isError: false, result: "real output" },
    });
    expect(state.messages.find((m) => m.toolCallId === "ev-1")?.result).toBe("real output");
    expect(state.toolCalls.get("ev-1")?.status).toBe("complete");
  });
});
});

describe("event-reducer.tool-start-idempotent", () => {
/**
 * Regression suite for change: fix-replay-duplicates-tool-and-flushed-rows
 *
 * `tool_execution_start` MUST be idempotent on `toolCallId`: replaying
 * the same start event MUST NOT push a duplicate `toolResult` row.
 * For in-flight (`running`) rows it updates in place; for terminal rows
 * (`complete`/`error`) it falls through to push so a hypothetical id
 * reuse doesn't silently overwrite a finalised tool card.
 */


function startEvt(toolCallId: string, command: string, ts = 1000): DashboardEvent {
  return {
    eventType: "tool_execution_start",
    timestamp: ts,
    data: { toolCallId, toolName: "bash", args: { command } },
  };
}

function endEvt(toolCallId: string, ts = 2000): DashboardEvent {
  return {
    eventType: "tool_execution_end",
    timestamp: ts,
    data: { toolCallId, isError: false, result: "ok" },
  };
}

describe("tool_execution_start idempotency", () => {
  it("two starts with identical toolCallId update in place; latest args win, original startedAt preserved", () => {
    let s = createInitialState();
    s = reduceEvent(s, startEvt("t1", "first", 1000));
    s = reduceEvent(s, startEvt("t1", "second", 1100));

    const t1Rows = s.messages.filter((m) => m.toolCallId === "t1");
    expect(t1Rows).toHaveLength(1);
    expect((t1Rows[0].args as { command: string }).command).toBe("second");
    expect(t1Rows[0].toolStatus).toBe("running");
    // startedAt preserved from the original push so duration derivation at
    // tool_execution_end stays correct.
    expect(t1Rows[0].startedAt).toBe(1000);
  });

  it("start replayed after the tool is already complete preserves terminal state", () => {
    let s = createInitialState();
    s = reduceEvent(s, startEvt("t1", "first", 1000));
    s = reduceEvent(s, endEvt("t1", 1500));
    // Capture terminal-state shape
    const before = s.messages.find((m) => m.toolCallId === "t1");
    expect(before?.toolStatus).toBe("complete");
    expect(before?.result).toBe("ok");

    // Replay the start event — the duplicate-key push must NOT happen.
    s = reduceEvent(s, startEvt("t1", "second", 2000));

    const t1Rows = s.messages.filter((m) => m.toolCallId === "t1");
    expect(t1Rows).toHaveLength(1);
    // toolStatus and result preserved — in-place update only refreshes
    // args/toolName, never clobbers terminal data.
    expect(t1Rows[0].toolStatus).toBe("complete");
    expect(t1Rows[0].result).toBe("ok");
    // args reflect the replayed event
    expect((t1Rows[0].args as { command: string }).command).toBe("second");
  });

  it("N-fold replay of the same tool sequence produces N rows, not 2N", () => {
    const events: DashboardEvent[] = [
      startEvt("t1", "ls", 1000),
      endEvt("t1", 1100),
      startEvt("t2", "pwd", 1200),
      endEvt("t2", 1300),
      startEvt("t3", "whoami", 1400),
      endEvt("t3", 1500),
    ];

    // First pass
    let s = createInitialState();
    for (const e of events) s = reduceEvent(s, e);
    const firstPassToolCount = s.messages.filter((m) => m.role === "toolResult").length;
    expect(firstPassToolCount).toBe(3);

    // Replay same sequence on top of existing state — must NOT double
    for (const e of events) s = reduceEvent(s, e);
    const secondPassToolCount = s.messages.filter((m) => m.role === "toolResult").length;
    expect(secondPassToolCount).toBe(3);
  });
});
});

describe("event-reducer.undefined-toolname", () => {
/**
 * Regression suite for change: fix-reducer-crash-undefined-toolname
 *
 * A live `tool_execution_start` event can arrive with `data.toolName`
 * absent (pi core emits it that way for some tools; the bridge forwards
 * it verbatim). The reducer's start handler previously cast `toolName as
 * string` and called `.toLowerCase()` unguarded, throwing
 * `TypeError: Cannot read properties of undefined (reading 'toLowerCase')`.
 * Because the reducer also runs at App level (rehydrate re-reduce) above
 * every error boundary, that throw black-screened the whole app.
 *
 * The reducer MUST tolerate an absent/non-string toolName: coalesce to a
 * stable fallback (`"unknown"`), never throw, and render the tool card.
 */


function startEvt(data: Record<string, unknown>, ts = 1000): DashboardEvent {
  return { eventType: "tool_execution_start", timestamp: ts, data } as DashboardEvent;
}

describe("reduceEvent — tool_execution_start with a malformed toolName", () => {
  it("does not throw and yields a running card with the fallback name when toolName is undefined", () => {
    const s0 = createInitialState();
    let s = s0;
    expect(() => {
      s = reduceEvent(s0, startEvt({ toolCallId: "t1", toolName: undefined, args: {} }));
    }).not.toThrow();

    const tc = s.toolCalls.get("t1");
    expect(tc).toBeDefined();
    expect(tc?.status).toBe("running");
    expect(tc?.toolName).toBe("unknown");

    const row = s.messages.find((m) => m.toolCallId === "t1");
    expect(row?.toolStatus).toBe("running");
    expect(row?.toolName).toBe("unknown");

    // Unknown name is neither write nor edit → no file-change flag.
    expect(s.hasFileChanges).toBe(false);
  });

  it("does not throw when toolName is a non-string value", () => {
    const s0 = createInitialState();
    let s = s0;
    expect(() => {
      s = reduceEvent(s0, startEvt({ toolCallId: "t2", toolName: 42, args: {} }));
    }).not.toThrow();
    expect(s.toolCalls.get("t2")?.toolName).toBe("unknown");
  });

  it("leaves a valid toolName unaffected (Write still flags hasFileChanges)", () => {
    let s = createInitialState();
    s = reduceEvent(s, startEvt({ toolCallId: "t3", toolName: "Write", args: {} }));
    expect(s.toolCalls.get("t3")?.toolName).toBe("Write");
    expect(s.hasFileChanges).toBe(true);
    expect(s.messages.find((m) => m.toolCallId === "t3")?.toolName).toBe("Write");
  });
});
});
