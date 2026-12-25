// Forked from pi-blackhole v0.6.0 tests/context-window.test.ts (MIT, © 2026 k0valik).
import { describe, expect, it } from "vitest";
import {
  contextIndicesFromEntryIds,
  contextOmittedNote,
  contextOnlyMessage,
  detectContextWindow,
} from "../core/context-window.js";

describe("detectContextWindow", () => {
  it("collects only entries with projected messages", () => {
    const manager = {
      buildSessionProjection: () => ({
        entries: [
          { sourceEntry: { id: "m0" }, messages: [{ role: "user" }] },
          { sourceEntry: { id: "m1" }, messages: [] },
          { sourceEntry: { id: "c1" }, messages: [{ role: "user" }] },
          { sourceEntry: { id: "m2" } },
          { sourceEntry: { id: "m3" }, messages: [{}] },
        ],
      }),
    };
    expect(detectContextWindow(manager)).toEqual({
      status: "available",
      entryIds: new Set(["m0", "c1", "m3"]),
    });
  });

  it("keeps context-edit targets recallable because their original body is not live", () => {
    const manager = {
      buildSessionProjection: () => ({
        entries: [
          { sourceEntry: { id: "m0", type: "message" }, messages: [{ role: "user" }] },
          { sourceEntry: { id: "m1", type: "message" }, messages: [{ role: "assistant" }] },
          { sourceEntry: { id: "e1", type: "context_edit", targetId: "m0" }, messages: [] },
          { sourceEntry: { id: "e2", type: "context_edit", targetId: "m1" }, messages: [] },
        ],
      }),
    };
    expect(detectContextWindow(manager)).toEqual({ status: "available", entryIds: new Set() });
  });

  it("fails open when the manager has no projection method", () => {
    expect(detectContextWindow({})).toMatchObject({ status: "unavailable" });
    expect(detectContextWindow(undefined)).toMatchObject({ status: "unavailable" });
  });

  it("fails open when the projection throws", () => {
    const manager = {
      buildSessionProjection: () => {
        throw new Error("stale session context");
      },
    };
    expect(detectContextWindow(manager)).toEqual({
      status: "unavailable",
      reason: "stale session context",
    });
  });

  it("fails open when the projection is malformed", () => {
    const manager = { buildSessionProjection: () => ({ entries: "nope" }) };
    expect(detectContextWindow(manager)).toMatchObject({ status: "unavailable" });
  });

  it.each([
    ["null row", null],
    ["non-array messages", { sourceEntry: { id: "m1" }, messages: null }],
    ["null source entry", { sourceEntry: null, messages: [] }],
  ])("fails open for a malformed projection row (%s)", (_label, badRow) => {
    const manager = {
      buildSessionProjection: () => ({
        entries: [{ sourceEntry: { id: "m0" }, messages: [{ role: "user" }] }, badRow],
      }),
    };
    expect(detectContextWindow(manager)).toMatchObject({ status: "unavailable" });
  });

  it("keeps an ambiguous persisted omission target live", () => {
    const persisted = {
      role: "toolResult",
      toolCallId: "call-1",
      content: "same output",
    };
    const branch = [
      { id: "t1", type: "message", message: persisted },
      {
        id: "c1",
        type: "compaction",
        details: {
          retainedToolOutputProjection: {
            version: 1,
            retainedTokens: 0,
            omittedTokens: 1,
            pendingCount: 0,
            omissions: [{ entryId: "t1", marker: "[omitted]" }],
          },
        },
      },
    ];
    const manager = {
      getBranch: () => branch,
      buildSessionProjection: () => ({
        entries: [
          { sourceEntry: { id: "t1" }, messages: [structuredClone(persisted)] },
          { sourceEntry: { id: "t2" }, messages: [structuredClone(persisted)] },
        ],
      }),
    };
    expect(detectContextWindow(manager)).toEqual({
      status: "available",
      entryIds: new Set(["t1", "t2"]),
    });
  });
});

describe("contextIndicesFromEntryIds", () => {
  it("maps live entry ids to recall indices", () => {
    const detection = {
      status: "available" as const,
      entryIds: new Set(["m0", "m1", "c1"]),
    };
    expect(
      contextIndicesFromEntryIds(
        detection,
        new Map([
          ["m0", 0],
          ["m1", 2],
        ]),
      ),
    ).toEqual(new Set([0, 2]));
  });

  it("returns undefined when detection is unavailable", () => {
    expect(
      contextIndicesFromEntryIds(
        { status: "unavailable", reason: "no projection" },
        new Map([["m0", 0]]),
      ),
    ).toBeUndefined();
    expect(contextIndicesFromEntryIds(undefined, new Map([["m0", 0]]))).toBeUndefined();
  });

  it("fails open when available detection has malformed entry ids", () => {
    expect(
      contextIndicesFromEntryIds(
        { status: "available", entryIds: undefined as unknown as Set<string> },
        new Map([["m0", 0]]),
      ),
    ).toBeUndefined();
  });
});

describe("context guard notes", () => {
  it("teaches that a ref-only result is already live context", () => {
    expect(contextOnlyMessage([1, 2], "refs")).toContain(
      "This context is already in the current window (#1-2)",
    );
    expect(contextOnlyMessage([1, 2], "refs")).toContain("Open an older entry");
  });

  it("teaches that all search matches are already live context", () => {
    expect(contextOnlyMessage([1, 2], "matches")).toContain(
      "All matches are already in the current window (#1-2)",
    );
    expect(contextOnlyMessage([1, 2], "matches")).toContain("Refine the query");
  });

  it("reports the omitted live item count without listing live indices", () => {
    expect(contextOmittedNote([3, 1, 2], "refs")).toBe(
      "3 entries already in the current window (omitted)",
    );
    expect(contextOmittedNote([2], "matches")).toBe(
      "1 match already in the current window (omitted)",
    );
  });

  it("caps the listed indices in an all-live teaching message", () => {
    expect(contextOnlyMessage([1, 2, 3, 4, 5, 6, 7, 8], "matches")).toBe(
      "All matches are already in the current window (#1-5, … +3 more); recall would only duplicate them. Refine the query or search older history.",
    );
  });

  it("returns an empty note when nothing was omitted", () => {
    expect(contextOmittedNote([], "refs")).toBe("");
  });
});
