/**
 * `collapseSnapshotRuns` — the client-side collapse of superseded assistant
 * text snapshots at each finalised message (change: bound-client-session-memory,
 * design D1). Pure helper; scenarios E1–E5, E7, E8 of the change's test-plan.
 * Reduce-equivalence (E6, E9) lives in
 * `packages/server/src/__tests__/collapse-snapshot-runs-equivalence.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { collapseSnapshotRuns } from "../collapse-snapshot-runs.js";
import type { DashboardEvent } from "../types.js";

let ts = 0;
function ev(eventType: string, data: Record<string, unknown> = {}): DashboardEvent {
  ts += 1;
  return { eventType, timestamp: ts, data };
}
const start = () => ev("message_start", { message: { role: "assistant", content: [] } });
const text = (t: string) => ev("message_update", { message: { role: "assistant", content: [{ type: "text", text: t }] } });
const thinking = (type: string, extra: Record<string, unknown> = {}) =>
  ev("message_update", { assistantMessageEvent: { type, ...extra } });
const end = (role = "assistant") => ev("message_end", { message: { role, content: [{ type: "text", text: "final" }] } });
const id = (e: DashboardEvent) => e;

describe("collapseSnapshotRuns", () => {
  it("E1: 500 text updates collapse to the last one, same references", () => {
    const updates = Array.from({ length: 500 }, (_, i) => text("x".repeat(i + 1)));
    const s = start();
    const e = end();
    const input = [s, ...updates, e];
    const out = collapseSnapshotRuns(input, id, input.length - 1);
    expect(out).toHaveLength(3);
    expect(out[0]).toBe(s);
    expect(out[1]).toBe(updates[499]);
    expect(out[2]).toBe(e);
  });

  it("E2: the snapshot before a mid-message tool start survives", () => {
    const u = [text("a"), text("ab"), text("abc")];
    const ts1 = ev("tool_execution_start", { toolCallId: "c1" });
    const te1 = ev("tool_execution_end", { toolCallId: "c1" });
    const v = [text("abcd"), text("abcde"), text("abcdef"), text("abcdefg")];
    const e = end();
    const input = [...u, ts1, te1, ...v, e];
    const out = collapseSnapshotRuns(input, id, input.length - 1);
    expect(out).toEqual([u[2], ts1, te1, v[3], e]);
    expect(out[0]).toBe(u[2]);
    expect(out[3]).toBe(v[3]);
  });

  it("E3: thinking updates are skipped over, never removed", () => {
    const t1 = text("one");
    const th = [
      thinking("thinking_start"),
      thinking("thinking_delta", { delta: "a" }),
      thinking("thinking_delta", { delta: "b" }),
      thinking("thinking_delta", { delta: "c" }),
      thinking("thinking_end"),
    ];
    const t2 = text("one two");
    const t3 = text("one two three");
    const e = end();
    const input = [t1, ...th, t2, t3, e];
    const out = collapseSnapshotRuns(input, id, input.length - 1);
    expect(out).toEqual([...th, t3, e]);
    for (let i = 0; i < th.length; i++) expect(out[i]).toBe(th[i]);
  });

  it("E3b: a thinking update that also carries data.message is still thinking", () => {
    const t1 = text("a");
    const th = ev("message_update", {
      assistantMessageEvent: { type: "thinking_delta", delta: "x" },
      message: { role: "assistant", content: [{ type: "text", text: "a" }] },
    });
    const t2 = text("ab");
    const e = end();
    const input = [t1, th, t2, e];
    expect(collapseSnapshotRuns(input, id, 3)).toEqual([th, t2, e]);
  });

  it.each(["custom", "user", "toolResult"])("E4: a %s message_end collapses nothing", (role) => {
    const input = [text("a"), text("ab"), text("abc"), end(role)];
    const out = collapseSnapshotRuns(input, id, input.length - 1);
    expect(out).toBe(input);
  });

  it("E5: the range starts after the previous message_end (no assistant message_start)", () => {
    const a = text("A");
    const aEnd = end();
    const b = [text("B"), text("BB"), text("BBB")];
    const bEnd = end();
    const input = [a, aEnd, ...b, bEnd];
    const out = collapseSnapshotRuns(input, id, input.length - 1);
    expect(out).toEqual([a, aEnd, b[2], bEnd]);
  });

  it("collapses every assistant message_end at or after fromIndex", () => {
    const a = [text("A"), text("AA")];
    const aEnd = end();
    const b = [text("B"), text("BB")];
    const bEnd = end();
    const input = [...a, aEnd, ...b, bEnd];
    expect(collapseSnapshotRuns(input, id, 0)).toEqual([a[1], aEnd, b[1], bEnd]);
    // From B's end only: A's run stays untouched.
    expect(collapseSnapshotRuns(input, id, 5)).toEqual([...a, aEnd, b[1], bEnd]);
    // fromIndex past every end: unchanged reference.
    const tail = [...input, text("C"), text("CC")];
    expect(collapseSnapshotRuns(tail, id, 6)).toBe(tail);
  });

  it("an update without an assistant message ends a run (it is not a snapshot)", () => {
    const t1 = text("a");
    const odd = ev("message_update", { assistantMessageEvent: { type: "text_delta", delta: "b" } });
    const t2 = text("ab");
    const e = end();
    const input = [t1, odd, t2, e];
    expect(collapseSnapshotRuns(input, id, 3)).toBe(input);
  });

  it("E7: boundary inputs return the input unchanged", () => {
    const empty: DashboardEvent[] = [];
    expect(collapseSnapshotRuns(empty, id, 0)).toBe(empty);
    const lone = [end()];
    expect(collapseSnapshotRuns(lone, id, 0)).toBe(lone);
    const one = [text("a"), end()];
    expect(collapseSnapshotRuns(one, id, 0)).toBe(one);
    const none = [ev("tool_execution_start", { toolCallId: "c" }), end()];
    expect(collapseSnapshotRuns(none, id, 0)).toBe(none);
    expect(collapseSnapshotRuns(one, id, 10)).toBe(one);
  });

  it("E8: frozen inputs are not mutated; accessor works for wrapped and bare items", () => {
    const events = [start(), text("a"), text("ab"), end()];
    const bare = Object.freeze([...events]);
    const outBare = collapseSnapshotRuns(bare, id, 0);
    expect(bare).toHaveLength(4);
    expect(Object.isFrozen(bare)).toBe(true);
    expect(outBare).toEqual([events[0], events[2], events[3]]);

    const wrapped = Object.freeze(events.map((event, i) => Object.freeze({ seq: 10 + i, event })));
    const outWrapped = collapseSnapshotRuns(wrapped, (c) => c.event, 0);
    expect(wrapped).toHaveLength(4);
    expect(outWrapped.map((c) => c.seq)).toEqual([10, 12, 13]);
    expect(outWrapped[1]).toBe(wrapped[2]);
  });
});
