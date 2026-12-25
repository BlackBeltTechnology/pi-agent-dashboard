import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../event-reducer.js";
import { createHistoryGapRow } from "../history-gap.js";
import { derivePromptRail, holdsPlace, promptRowKey } from "../prompt-rail.js";
import { promptPreview, railIndexFromPointer, railMarkCount, railMarkOf, resolveRailPosition } from "../prompt-rail-view.js";

// See change: add-chat-prompt-rail (test-plan E1-E9).

let clock = 1_000;
const row = (role: ChatMessage["role"], id: string, content = "", extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role,
  content,
  timestamp: ++clock,
  ...extra,
});
const user = (id: string, content = `prompt ${id}`, extra: Partial<ChatMessage> = {}) => row("user", id, content, extra);
const reply = (id: string, content = `reply ${id}`) => row("assistant", id, content);
const promptsOf = (rows: ChatMessage[]) => derivePromptRail(rows, false).items.filter((i) => i.kind === "prompt");

describe("derivePromptRail", () => {
  it("E1: lists 12 prompts in row order and nothing else", () => {
    const rows: ChatMessage[] = [];
    for (let i = 0; i < 12; i++) {
      rows.push(user(`u${i}`), row("thinking", `t${i}`, "hm"), row("toolResult", `c${i}`), reply(`a${i}`));
    }
    const items = derivePromptRail(rows, false).items;
    expect(items.map((i) => i.rowIndex)).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44]);
    expect(items.every((i) => i.kind === "prompt")).toBe(true);
    expect(items[3].label).toBe("prompt u3");
  });

  it("E2: includes running and steered prompts that have no turnIndex", () => {
    const rows = [user("u0"), row("toolResult", "c0"), user("u1", "steer", { turnIndex: 4 })];
    expect(promptsOf(rows)).toHaveLength(2);
  });

  it("E3: gives rows with the same id different keys", () => {
    const rows = [user("msg-0", "old"), reply("a"), user("msg-0", "new")];
    const [a, b] = promptsOf(rows);
    expect(a.key).not.toBe(b.key);
    expect(promptRowKey(rows[2])).toBe(b.key);
  });

  it("returns the previous model when a streamed chunk only changes the array identity", () => {
    const rows = [user("u0"), reply("a0"), user("u1")];
    const first = derivePromptRail(rows, false);
    expect(derivePromptRail([...rows], false, first)).toBe(first);
    expect(derivePromptRail([...rows, user("u2")], false, first)).not.toBe(first);
  });
});

describe("marks", () => {
  it("E4: groups neighbours once the marks would be closer than 5px", () => {
    expect(railMarkCount(80, 395)).toBe(80);
    expect(railMarkCount(81, 395)).toBe(80);
    const marks = Array.from({ length: 81 }, (_, i) => railMarkOf(i, 81, 80));
    expect(marks[0]).toBe(0);
    expect(marks[80]).toBe(79);
    expect(new Set(marks).size).toBe(80);
    expect(marks).toEqual([...marks].sort((a, b) => a - b));
  });

  it("E5: maps the pointer to the nearest entry and clamps outside the track", () => {
    expect([-5, 0, 54, 110, 200].map((y) => railIndexFromPointer(y, 110, 12))).toEqual([0, 0, 5, 11, 11]);
    expect(railIndexFromPointer(5, 0, 1)).toBe(0);
  });
});

describe("promptPreview", () => {
  const preview = (rows: ChatMessage[], index = 0, loadable = false) => promptPreview(rows, derivePromptRail(rows, loadable), index);

  it("E6: shows skill name and args, flags image prompts, and skips compaction notices", () => {
    const skill = { name: "implement", location: "/s", body: "LONG BODY", args: "the rail" } as never;
    expect(preview([user("u", "<skill>LONG BODY</skill>", { skill })])).toMatchObject({ text: "implement the rail", reply: "" });
    const image = preview([user("u", "", { images: [{ data: "", mimeType: "image/png" }] as never })]);
    expect(image).toMatchObject({ text: "", imageOnly: true });
    expect(preview([user("u"), row("toolResult", "c")])?.reply).toBe("");
    const compacted = preview([user("u"), reply("a", "The **real** `reply`"), row("assistant", "compact-2", "── Session compacted ──")]);
    expect(compacted?.reply).toBe("The real reply");
  });

  it("does not show a reply that is still streaming", () => {
    const rows = [user("u"), reply("a", "finished"), { ...reply("b", "partial"), isStreaming: true }];
    expect(preview(rows)?.reply).toBe("finished");
  });

  it("E7: never crosses missing messages, whether or not they can still be loaded", () => {
    const rows = [user("A"), reply("a", "before gap"), createHistoryGapRow(), reply("x", "after gap"), user("B")];
    const kinds = (loadable: boolean) => derivePromptRail(rows, loadable).items.map((i) => i.kind);
    expect(preview(rows, 0, true)?.reply).toBe("before gap");
    expect(preview(rows, 0, false)?.reply).toBe("before gap");
    expect(kinds(true)).toEqual(["prompt", "gap", "prompt"]);
    expect(kinds(false)).toEqual(["prompt", "prompt"]);
  });
});

describe("resolveRailPosition", () => {
  // rows: 0 reply | 1 U1 | 2 reply | 3 U2 | 4 reply | 5 reply | 6 U3 | 7 reply
  const rows = [reply("a0"), user("U1"), reply("a1"), user("U2"), reply("a2"), reply("a3"), user("U3"), reply("a4")];
  const model = derivePromptRail(rows, false);
  const at = (topRow: number, extra = {}) => resolveRailPosition(model, { topRow, bottomRow: topRow, atEnd: false, chosenKey: null, ...extra });

  it("E8: resolves the current prompt from the top of the viewport", () => {
    expect(at(5)).toMatchObject({ current: 1, previous: 0, next: 2 });
    expect(at(0)).toMatchObject({ current: null, previous: null, next: 0 });
    expect(at(4, { bottomRow: 7, atEnd: true }).current).toBe(2);
  });

  it("E8: has no current prompt after missing messages", () => {
    const gapped = [user("H"), reply("h"), createHistoryGapRow(), reply("x"), user("T"), reply("t")];
    const m = derivePromptRail(gapped, true);
    const between = resolveRailPosition(m, { topRow: 3, bottomRow: 3, atEnd: false, chosenKey: null });
    expect(between).toMatchObject({ current: null, previous: 0, next: 2 });
    const tailless = derivePromptRail(gapped.slice(0, 4), true);
    expect(resolveRailPosition(tailless, { topRow: 3, bottomRow: 3, atEnd: true, chosenKey: null }).current).toBeNull();
  });

  it("E9: a chosen prompt wins until it is released", () => {
    expect([42, 43].map((now) => holdsPlace(40, now))).toEqual([true, false]);
    const chosenKey = model.items[1].key;
    expect(at(6, { atEnd: true, chosenKey }).current).toBe(1);
    expect(at(6, { atEnd: true }).current).toBe(2);
  });

  it("reports the entries whose turns are on screen", () => {
    expect(at(2, { bottomRow: 4 })).toMatchObject({ firstVisible: 0, lastVisible: 1 });
  });
});
