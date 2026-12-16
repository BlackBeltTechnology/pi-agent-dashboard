/**
 * Reduce-equivalence gate for the client-side snapshot-run collapse (change:
 * bound-client-session-memory, test-plan E6 + E9).
 *
 * `collapseSnapshotRuns` (packages/shared) is applied by the client to its
 * replay buffer and plugin event store at every assistant `message_end`.
 * Dropping an event is legal only when the CLIENT reducer builds the same
 * `SessionState`, so — like `replay-compaction-equivalence.test.ts` — this test
 * crosses into `packages/client` and reduces raw versus collapsed streams.
 *
 * If this file ever fails, the collapse rule is wrong — not the test.
 */

import { collapseSnapshotRuns } from "@blackbelt-technology/pi-dashboard-shared/collapse-snapshot-runs.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { createInitialState, reduceEvent, type SessionState } from "../../../client/src/lib/chat/event-reducer.js";
import type { StoredEvent } from "../persistence/memory-event-store.js";
import { REPLAY_FIXTURES, StreamBuilder } from "./fixtures/replay-streams.js";

const getEvent = (e: StoredEvent): DashboardEvent => e.event;

function reduceAll(stored: readonly StoredEvent[]): SessionState {
  return stored.reduce((s, e) => reduceEvent(s, e.event), createInitialState());
}

/** Collapse the way the stores do: one call per appended event (live path). */
function collapseIncrementally(raw: readonly StoredEvent[]): readonly StoredEvent[] {
  let acc: readonly StoredEvent[] = [];
  for (const e of raw) acc = collapseSnapshotRuns([...acc, e], getEvent, acc.length);
  return acc;
}

function expectEquivalent(raw: StoredEvent[]): readonly StoredEvent[] {
  const whole = collapseSnapshotRuns(raw, getEvent, 0);
  expect(reduceAll(whole)).toEqual(reduceAll(raw));
  expect(collapseIncrementally(raw)).toEqual(whole);
  return whole;
}

const assistant = (content: unknown[]) => ({ role: "assistant", content });
const textUpdate = (t: string) => ({ message: assistant([{ type: "text", text: t }]) });

/** A windowed replay that starts in the middle of an assistant message. */
function midMessageWindow(): StoredEvent[] {
  const b = new StreamBuilder();
  b.push("message_update", textUpdate("Already half"));
  b.push("message_update", textUpdate("Already half way"));
  b.push("tool_execution_start", { toolCallId: "c1", toolName: "read", args: {} });
  b.push("tool_execution_end", { toolCallId: "c1", toolName: "read", result: "ok" });
  b.push("message_update", textUpdate("Already half way. Done"));
  b.push("message_update", textUpdate("Already half way. Done now."));
  b.push("message_end", { message: assistant([{ type: "text", text: "Already half way. Done now." }]), entryId: "a1" });
  b.push("message_start", { message: { role: "user", content: [{ type: "text", text: "next" }] }, entryId: "u2" });
  b.push("message_end", { message: { role: "user", content: [{ type: "text", text: "next" }] }, entryId: "u2" });
  b.push("message_start", { message: assistant([]) });
  b.push("message_update", { assistantMessageEvent: { type: "thinking_start" } });
  b.push("message_update", textUpdate("B"));
  b.push("message_update", { assistantMessageEvent: { type: "thinking_delta", delta: "hm" } });
  b.push("message_update", textUpdate("BB"));
  b.push("message_update", { assistantMessageEvent: { type: "thinking_end" } });
  b.push("message_update", textUpdate("BBB"));
  b.push("message_end", { message: assistant([{ type: "text", text: "BBB" }]), entryId: "a2" });
  return b.build();
}

/** state-replay shape: assistant updates with no assistant `message_start`. */
function noStartWindow(): StoredEvent[] {
  const b = new StreamBuilder();
  b.push("message_update", textUpdate("A"));
  b.push("message_end", { message: assistant([{ type: "text", text: "A" }]), entryId: "a1" });
  for (const t of ["B", "BB", "BBB"]) b.push("message_update", textUpdate(t));
  b.push("message_end", { message: assistant([{ type: "text", text: "BBB" }]), entryId: "a2" });
  return b.build();
}

describe("collapseSnapshotRuns — reduce-equivalence (E9)", () => {
  for (const [name, build] of Object.entries(REPLAY_FIXTURES)) {
    it(`fixture ${name}`, () => {
      expectEquivalent(build());
    });
  }

  it("textToolText keeps the snapshot before the tool start and shrinks", () => {
    const raw = REPLAY_FIXTURES.textToolText();
    const collapsed = expectEquivalent(raw);
    expect(collapsed.length).toBeLessThan(raw.length);
    const toolIdx = collapsed.findIndex((e) => e.event.eventType === "tool_execution_start");
    expect(collapsed[toolIdx - 1].event.eventType).toBe("message_update");
  });

  it("windowed replay starting mid-message (interleaved thinking)", () => {
    const raw = midMessageWindow();
    const collapsed = expectEquivalent(raw);
    expect(collapsed.length).toBeLessThan(raw.length);
  });

  it("state-replay shape without assistant message_start", () => {
    const collapsed = expectEquivalent(noStartWindow());
    expect(collapsed.filter((e) => e.event.eventType === "message_update")).toHaveLength(2);
  });

  it("a rule that drops the pre-tool snapshot would NOT be equivalent (the gate bites)", () => {
    const raw = REPLAY_FIXTURES.textToolText();
    const toolIdx = raw.findIndex((e) => e.event.eventType === "tool_execution_start");
    const broken = collapseSnapshotRuns(raw, getEvent, 0).filter((e) => e !== raw[toolIdx - 1]);
    expect(reduceAll(broken)).not.toEqual(reduceAll(raw));
  });
});

describe("collapseSnapshotRuns — contentless message_end (E6)", () => {
  it("falls back to the last snapshot's text", () => {
    const b = new StreamBuilder();
    b.push("message_start", { message: assistant([]) });
    for (const t of ["a", "ab", "abc"]) b.push("message_update", textUpdate(t));
    b.push("message_end", { message: { role: "assistant" }, entryId: "a1" });
    const raw = b.build();
    const collapsed = expectEquivalent(raw);
    expect(collapsed).toHaveLength(3);
    const rows = reduceAll(collapsed).messages.filter((m) => m.role === "assistant");
    expect(rows.map((m) => m.content)).toEqual(["abc"]);
  });
});
