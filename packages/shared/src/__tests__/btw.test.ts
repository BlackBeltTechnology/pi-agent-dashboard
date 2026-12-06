/**
 * Side thread (`/btw`): payload fold, staleness, command parsing, protocol
 * union membership and the core replay path.
 * See change: add-btw-side-thread (test-plan E29, E30, E33; tasks 2.1–2.3).
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import type { BrowserToServerMessage, ServerToBrowserMessage } from "../browser-protocol.js";
import {
  BTW_ENTRY_TYPE,
  computeBtwStaleness,
  foldBtwEntries,
  isBtwCommandName,
  isCoreReservedEntryType,
  parseBtwCommand,
} from "../btw.js";
import type { ExtensionToServerMessage, ServerToExtensionMessage } from "../protocol.js";
import { replayEntriesAsEvents } from "../state-replay.js";

const AT = "2026-12-05T10:00:00.000Z";
let n = 0;
function btw(data: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  n++;
  return { type: "custom", customType: BTW_ENTRY_TYPE, id: `b${n}`, parentId: null, timestamp: AT, data: { v: 1, at: AT, ...data }, ...extra };
}
const seed = (threadId: string, extra: Record<string, unknown> = {}) =>
  btw({ threadId, kind: "seed", copiedAtEntryId: "c1", copiedUserTurns: 1, mainTurnInProgress: false, truncated: false, transcript: "User: hi", ...extra });
const turn = (threadId: string, turnId: string, extra: Record<string, unknown> = {}) =>
  btw({ threadId, kind: "turn", turnId, question: `q-${turnId}`, answer: `a-${turnId}`, status: "done", model: "faux/faux-1", ...extra });
const cleared = (threadId: string) => btw({ threadId, kind: "cleared" });
const handoff = (threadId: string, upToTurnId: string) =>
  btw({ threadId, kind: "handoff", handoffId: `h-${upToTurnId}`, mode: "inject", upToTurnId, text: "T", delivery: "sent" });

describe("foldBtwEntries (E29)", () => {
  it("cleared thread folds to null", () => {
    expect(foldBtwEntries([seed("A"), turn("A", "t1"), turn("A", "t2"), cleared("A")]).thread).toBeNull();
  });

  it("a later seed starts a new thread after clear", () => {
    const { thread } = foldBtwEntries([seed("A"), turn("A", "t1"), cleared("A"), seed("B"), turn("B", "t9")]);
    expect(thread?.threadId).toBe("B");
    expect(thread?.turns.map((t) => t.turnId)).toEqual(["t9"]);
  });

  it("hand-off marks turns up to upToTurnId as sent and the thread continues", () => {
    const { thread } = foldBtwEntries([seed("A"), turn("A", "t1"), turn("A", "t2"), handoff("A", "t2"), turn("A", "t3")]);
    expect(thread?.threadId).toBe("A");
    expect(thread?.turns.map((t) => [t.turnId, t.sentToMain])).toEqual([["t1", true], ["t2", true], ["t3", false]]);
    expect(thread?.handoffs).toHaveLength(1);
  });

  it("keeps stopped and error turns", () => {
    const { thread } = foldBtwEntries([
      seed("A"),
      turn("A", "t1", { status: "stopped", answer: "abc" }),
      turn("A", "t2", { status: "error", error: "ProviderError", answer: "" }),
    ]);
    expect(thread?.turns.map((t) => t.status)).toEqual(["stopped", "error"]);
    expect(thread?.turns[1].error).toBe("ProviderError");
  });
});

describe("foldBtwEntries (E30)", () => {
  it("ignores unknown versions and keeps turns written on other branches in file order", () => {
    const entries = [
      seed("A"),
      turn("A", "t1", {}),
      { ...turn("A", "t2"), parentId: "L2" },
      { type: "custom", customType: BTW_ENTRY_TYPE, id: "x", data: { v: 2, threadId: "A", kind: "turn" } },
    ];
    let res!: ReturnType<typeof foldBtwEntries>;
    expect(() => { res = foldBtwEntries(entries); }).not.toThrow();
    expect(res.thread?.turns.map((t) => t.turnId)).toEqual(["t1", "t2"]);
    expect(res.unknownVersion).toBe(true);
  });

  it("ignores records for another thread id", () => {
    const { thread } = foldBtwEntries([seed("A"), turn("Z", "t1")]);
    expect(thread?.turns).toEqual([]);
  });
});

describe("computeBtwStaleness (E34 shared half)", () => {
  const msg = (id: string, role: string) => ({ type: "message", id, message: { role, content: [] } });
  it("counts user messages after the copy point; other branch otherwise", () => {
    const branch = [msg("u0", "user"), msg("c1", "assistant"), msg("u1", "user"), msg("a1", "assistant"), msg("u2", "user")];
    expect(computeBtwStaleness({ copiedAtEntryId: "c1" }, branch)).toEqual({ turnsSince: 2 });
    expect(computeBtwStaleness({ copiedAtEntryId: "zz" }, branch)).toEqual({ otherBranch: true });
    expect(computeBtwStaleness({ copiedAtEntryId: null }, branch)).toEqual({ turnsSince: 3 });
  });
});

describe("parseBtwCommand", () => {
  it("parses every form", () => {
    expect(parseBtwCommand("/btw why?")).toEqual({ kind: "ask", question: "why?" });
    expect(parseBtwCommand("/btw why this?\nand that?")).toEqual({ kind: "ask", question: "why this?\nand that?" });
    expect(parseBtwCommand("/btw")).toEqual({ kind: "open" });
    expect(parseBtwCommand("/btw   ")).toEqual({ kind: "open" });
    expect(parseBtwCommand("/btw:new q")).toEqual({ kind: "new", question: "q" });
    expect(parseBtwCommand("/btw:new")).toEqual({ kind: "new", question: "" });
    expect(parseBtwCommand("/btw:clear")).toEqual({ kind: "clear" });
    expect(parseBtwCommand("/btw:inject focus on X")).toEqual({ kind: "handoff", mode: "inject", instructions: "focus on X" });
    expect(parseBtwCommand("/btw:summarize")).toEqual({ kind: "handoff", mode: "summarize", instructions: "" });
    expect(parseBtwCommand("/btw:frobnicate")).toEqual({ kind: "unknown", sub: "frobnicate" });
    expect(parseBtwCommand("/btw:")).toEqual({ kind: "unknown", sub: "" });
  });
  it("is not fooled by lookalikes", () => {
    expect(parseBtwCommand("/btwx hello")).toBeNull();
    expect(parseBtwCommand("hello /btw")).toBeNull();
    expect(parseBtwCommand("btw hi")).toBeNull();
  });
  it("names and reserved types", () => {
    expect(isBtwCommandName("btw")).toBe(true);
    expect(isBtwCommandName("btw:tangent")).toBe(true);
    expect(isBtwCommandName("btwx")).toBe(false);
    expect(isCoreReservedEntryType("dashboard.btw")).toBe(true);
    expect(isCoreReservedEntryType("dashboard.x")).toBe(true);
    expect(isCoreReservedEntryType("flow-event")).toBe(false);
  });
});

describe("protocol unions (2.1)", () => {
  it("each new message is in its union", () => {
    expectTypeOf<{ type: "btw_command"; sessionId: string; op: "ask"; text: string }>().toMatchTypeOf<BrowserToServerMessage>();
    expectTypeOf<{ type: "btw_command"; sessionId: string; op: "abort" }>().toMatchTypeOf<ServerToExtensionMessage>();
    expectTypeOf<Extract<ExtensionToServerMessage, { type: "btw_state" }>>().not.toBeNever();
    expectTypeOf<Extract<ExtensionToServerMessage, { type: "btw_delta" }>>().not.toBeNever();
    expectTypeOf<Extract<ServerToBrowserMessage, { type: "btw_state" }>>().not.toBeNever();
    expectTypeOf<Extract<ServerToBrowserMessage, { type: "btw_delta" }>>().not.toBeNever();
    expectTypeOf<Extract<ExtensionToServerMessage, { type: "session_register" }>["capabilities"]>().toEqualTypeOf<{ btw?: 1 } | undefined>();
  });
});

describe("replayEntriesAsEvents core side-thread path (E33)", () => {
  it("emits one snapshot and never a custom_entry for dashboard.btw", () => {
    const entries = [
      seed("A"),
      turn("A", "t1"),
      turn("A", "t2"),
      { type: "custom", customType: "my-ext.note", id: "n1", timestamp: AT, data: { x: 1 } },
    ];
    const events = replayEntriesAsEvents("s1", entries).map((m) => m.event);
    const snaps = events.filter((e) => e.eventType === "btw_state");
    expect(snaps).toHaveLength(1);
    expect((snaps[0].data as any).state.thread.turns).toHaveLength(2);
    expect((snaps[0].data as any).state.thread.transcript).toBeUndefined();
    const customs = events.filter((e) => e.eventType === "custom_entry");
    expect(customs.filter((e) => (e.data as any).customType === BTW_ENTRY_TYPE)).toHaveLength(0);
    expect(customs.filter((e) => (e.data as any).customType === "my-ext.note")).toHaveLength(1);
  });

  it("dashboard.btw custom_message never renders and a declared plugin type cannot claim it", () => {
    const entries = [
      { type: "custom_message", customType: BTW_ENTRY_TYPE, id: "m1", timestamp: AT, content: "x" },
      { type: "custom", customType: BTW_ENTRY_TYPE, id: "p1", timestamp: AT, data: { seq: 1, eventType: "hijack", data: {} } },
    ];
    const events = replayEntriesAsEvents("s1", entries, undefined, { replayEntryTypes: [BTW_ENTRY_TYPE] }).map((m) => m.event);
    expect(events.filter((e) => e.eventType === "message_end")).toHaveLength(0);
    expect(events.filter((e) => e.eventType === "hijack")).toHaveLength(0);
  });

  it("emits no snapshot for a session without side-thread records", () => {
    const events = replayEntriesAsEvents("s1", [{ type: "message", id: "u", message: { role: "user", content: [] } }]);
    expect(events.some((m) => m.event.eventType === "btw_state")).toBe(false);
  });

  it("a cleared thread replays as an empty snapshot", () => {
    const events = replayEntriesAsEvents("s1", [seed("A"), turn("A", "t1"), cleared("A")]).map((m) => m.event);
    const snap = events.find((e) => e.eventType === "btw_state");
    expect(snap).toBeDefined();
    expect((snap?.data as any)?.state.thread).toBeNull();
  });
});
