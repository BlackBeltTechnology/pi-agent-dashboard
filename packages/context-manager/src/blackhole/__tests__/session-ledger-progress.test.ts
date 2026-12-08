// Forked from pi-blackhole v0.5.20 tests/session-ledger-progress.test.ts (MIT, © 2026 k0valik).
/**
 * Ported from upstream pi-observational-memory
 * Changes: import path from session-ledger/ → om/ledger/
 *
 * Tests V3 progress helpers — token counting, coverage tracking, index lookups.
 */
import { describe, expect, it } from "vitest";

import {
  earlierCoverageMarkerId,
  entryIndexById,
  isSourceEntry,
  lastValidUsageIndex,
  latestCoverageIndex,
  latestCoverageMarkerId,
  observationsCreatedAfterIndex,
  rawTokensAfterIndex,
  rawTokensSinceDropCoverage,
  rawTokensSinceLastCompaction,
  rawTokensSinceObservationCoverage,
  rawTokensSinceReflectionCoverage,
  realContextTokens,
} from "../om/ledger/index.js";
import {
  branchSummary,
  compactionEntry,
  observation,
  observationsDroppedEntry,
  observationsRecordedEntry,
  oldV2ObservationEntry,
  rawMessage,
  reflection,
  reflectionsRecordedEntry,
  textCustomMessage,
  V3_OBSERVATIONS_DROPPED,
  V3_OBSERVATIONS_RECORDED,
  V3_REFLECTIONS_RECORDED,
} from "./fixtures/session.js";

describe("session-ledger V3 progress helpers", () => {
  it("detects only raw/source entries as source entries", () => {
    // custom_message is excluded from observer source membership: extension
    // injections are main-model-facing and must not enter observer accounting.
    expect(isSourceEntry(textCustomMessage("raw-1", "abcd"))).toBe(false);
    expect(isSourceEntry(rawMessage("raw-1", "abcd"))).toBe(true);
    expect(isSourceEntry(branchSummary("sum-1", "abcd"))).toBe(true);
    expect(
      isSourceEntry(
        observationsRecordedEntry("om-1", {
          observations: [observation("aaaaaaaaaaaa")],
          coversUpToId: "raw-1",
        }),
      ),
    ).toBe(false);
    expect(isSourceEntry(compactionEntry("cmp-1"))).toBe(false);
  });

  it("builds a branch id to index map", () => {
    const entries = [branchSummary("raw-1", "abcd"), branchSummary("raw-2", "efgh")];
    expect(entryIndexById(entries).get("raw-1")).toBe(0);
    expect(entryIndexById(entries).get("raw-2")).toBe(1);
  });

  it("counts raw tokens after a branch index and ignores memory/compaction entries", () => {
    const entries = [
      branchSummary("raw-1", "aaaa"),
      observationsRecordedEntry("om-1", {
        observations: [observation("aaaaaaaaaaaa")],
        coversUpToId: "raw-1",
      }),
      branchSummary("raw-2", "bbbbbbbb"),
      compactionEntry("cmp-1", { firstKeptEntryId: "raw-2" }),
      branchSummary("sum-1", "cccccccccccc"),
    ];

    expect(rawTokensAfterIndex(entries, 0)).toBe(5); // raw-2: 2 + sum-1: 3
    expect(rawTokensAfterIndex(entries, 1)).toBe(5);
    expect(rawTokensAfterIndex(entries, 2)).toBe(3);
  });

  it("uses independent coverage clocks for observations, reflections, and drops", () => {
    const entries = [
      branchSummary("raw-1", "aaaa"),
      observationsRecordedEntry("om-aaaaaaaaaaaa", {
        observations: [observation("aaaaaaaaaaaa")],
        coversUpToId: "raw-1",
      }),
      branchSummary("raw-2", "bbbbbbbb"),
      reflectionsRecordedEntry("om-eeeeeeeeeeee", {
        reflections: [reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])],
        coversUpToId: "raw-2",
      }),
      branchSummary("raw-3", "cccccccccccc"),
      observationsDroppedEntry("om-drop-1", {
        observationIds: ["aaaaaaaaaaaa"],
        coversUpToId: "om-eeeeeeeeeeee",
      }),
      branchSummary("raw-4", "dddddddddddddddd"),
    ];

    expect(rawTokensSinceObservationCoverage(entries)).toBe(9); // raw-2 + raw-3 + raw-4
    expect(rawTokensSinceReflectionCoverage(entries)).toBe(7); // raw-3 + raw-4
    expect(rawTokensSinceDropCoverage(entries)).toBe(7); // covers ledger entry om-eeeeeeeeeeee, raw after it
  });

  it("lets coversUpToId point to a memory ledger entry", () => {
    const entries = [
      branchSummary("raw-1", "aaaa"),
      reflectionsRecordedEntry("om-eeeeeeeeeeee", {
        reflections: [reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])],
        coversUpToId: "raw-1",
      }),
      observationsDroppedEntry("om-drop-1", {
        observationIds: ["aaaaaaaaaaaa"],
        coversUpToId: "om-eeeeeeeeeeee",
      }),
      branchSummary("raw-2", "bbbbbbbb"),
    ];

    expect(latestCoverageIndex(entries, V3_OBSERVATIONS_DROPPED)).toBe(1);
    expect(rawTokensSinceDropCoverage(entries)).toBe(2);
  });

  it("chooses the max covered branch position, not merely latest ledger entry order", () => {
    const entries = [
      branchSummary("raw-1", "aaaa"),
      branchSummary("raw-2", "bbbbbbbb"),
      observationsRecordedEntry("om-aaaaaaaaaaaa", {
        observations: [observation("aaaaaaaaaaaa")],
        coversUpToId: "raw-2",
      }),
      observationsRecordedEntry("om-bbbbbbbbbbbb", {
        observations: [observation("bbbbbbbbbbbb")],
        coversUpToId: "raw-1",
      }),
      branchSummary("raw-3", "cccccccccccc"),
    ];

    expect(latestCoverageIndex(entries, V3_OBSERVATIONS_RECORDED)).toBe(1);
    expect(latestCoverageMarkerId(entries, V3_OBSERVATIONS_RECORDED)).toBe("raw-2");
    expect(rawTokensSinceObservationCoverage(entries)).toBe(3);
  });

  it("serves unanchored markers to worker inputs but never to coverage clocks", () => {
    const unanchoredMarker = {
      type: "custom",
      id: "om-unanchored-1",
      customType: "om.observations.unanchored",
      data: { observations: [observation("bbbbbbbbbbbb")] },
    };
    const entries = [
      branchSummary("raw-1", "aaaa"),
      observationsRecordedEntry("om-aaaaaaaaaaaa", {
        observations: [observation("aaaaaaaaaaaa")],
        coversUpToId: "raw-1",
      }),
      branchSummary("raw-2", "bbbbbbbb"),
      unanchoredMarker,
    ];

    // Input side: kept tail facts reach the reflector/dropper delta inputs.
    expect(observationsCreatedAfterIndex(entries as any, 1).map((o) => o.id)).toEqual([
      "bbbbbbbbbbbb",
    ]);
    // Coverage side: the unanchored marker moves no clock and claims no point.
    expect(latestCoverageIndex(entries as any, V3_OBSERVATIONS_RECORDED)).toBe(0);
    expect(latestCoverageMarkerId(entries as any, V3_OBSERVATIONS_RECORDED)).toBe("raw-1");
    expect(rawTokensSinceObservationCoverage(entries as any)).toBe(2); // raw-2 only
  });

  it("returns latest inner coverage marker and earlier marker by branch index", () => {
    const entries = [
      branchSummary("raw-1", "aaaa"),
      branchSummary("raw-2", "bbbbbbbb"),
      branchSummary("raw-3", "cccccccccccc"),
      observationsRecordedEntry("om-obs", {
        observations: [observation("aaaaaaaaaaaa")],
        coversUpToId: "raw-3",
      }),
      reflectionsRecordedEntry("om-ref", {
        reflections: [reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])],
        coversUpToId: "raw-2",
      }),
    ];

    expect(latestCoverageMarkerId(entries, V3_OBSERVATIONS_RECORDED)).toBe("raw-3");
    expect(latestCoverageMarkerId(entries, V3_REFLECTIONS_RECORDED)).toBe("raw-2");
    expect(earlierCoverageMarkerId(entries, "raw-3", "raw-2")).toBe("raw-2");
    expect(earlierCoverageMarkerId(entries, "raw-1", undefined)).toBe("raw-1");
    expect(earlierCoverageMarkerId(entries, "missing", "raw-2")).toBe("raw-2");
    expect(earlierCoverageMarkerId(entries, "missing-a", "missing-b")).toBeUndefined();
  });

  it("ignores invalid coverage markers and old V2 markers without throwing", () => {
    const entries = [
      branchSummary("raw-1", "aaaa"),
      oldV2ObservationEntry("v2-obs"),
      observationsRecordedEntry("om-obs-invalid", {
        observations: [observation("aaaaaaaaaaaa")],
        coversUpToId: "missing",
      }),
      branchSummary("raw-2", "bbbbbbbb"),
    ];

    expect(() => rawTokensSinceObservationCoverage(entries)).not.toThrow();
    expect(rawTokensSinceObservationCoverage(entries)).toBe(3);
    expect(latestCoverageIndex(entries, V3_REFLECTIONS_RECORDED)).toBe(-1);
  });

  it("counts raw tokens since the latest Pi compaction without throwing on old memory details", () => {
    const entries = [
      branchSummary("raw-1", "aaaa"),
      compactionEntry("cmp-1", { firstKeptEntryId: "raw-1" }),
      oldV2ObservationEntry("v2-obs"),
      branchSummary("raw-2", "bbbbbbbb"),
    ];

    expect(rawTokensSinceLastCompaction(entries)).toBe(3); // raw-1 + raw-2 from live tail starting at firstKeptEntryId
  });
});

describe("usage-aware progress helpers (plan-01 port)", () => {
  function assistantEntry(id: string, text: string, usageTokens: number, stopReason = "stop") {
    return rawMessage(id, text, {
      message: {
        role: "assistant",
        content: [{ type: "text", text }],
        stopReason,
        usage: {
          input: Math.floor(usageTokens / 2),
          output: Math.ceil(usageTokens / 2),
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: usageTokens,
        },
      },
    } as never);
  }

  function userEntry(id: string, text: string) {
    return rawMessage(id, text);
  }

  describe("lastValidUsageIndex", () => {
    it("finds the last valid usage at or before an index", () => {
      const entries = [
        assistantEntry("a1", "one", 100),
        userEntry("u1", "two"),
        assistantEntry("a2", "three", 200),
        userEntry("u2", "four"),
      ];
      expect(lastValidUsageIndex(entries, 3)).toBe(2);
      expect(lastValidUsageIndex(entries, 1)).toBe(0);
      expect(lastValidUsageIndex(entries, 0)).toBe(0);
    });

    it("skips error and aborted assistant messages", () => {
      const entries = [
        assistantEntry("a1", "one", 100),
        assistantEntry("a2", "two", 200, "error"),
        assistantEntry("a3", "three", 300, "aborted"),
      ];
      expect(lastValidUsageIndex(entries, 2)).toBe(0);
      expect(lastValidUsageIndex(entries, 1)).toBe(0);
    });

    it("returns -1 when nothing is usable", () => {
      const entries = [userEntry("u1", "one"), userEntry("u2", "two")];
      expect(lastValidUsageIndex(entries, 1)).toBe(-1);
      expect(lastValidUsageIndex([], -1)).toBe(-1);
    });
  });

  describe("realContextTokens", () => {
    it("sums the last valid usage plus trailing estimate when no compaction", () => {
      const entries = [
        userEntry("u1", "aaaa"), // 1 token, before usage
        assistantEntry("a1", "one", 100),
        userEntry("u2", "bbbbbbbb"), // 2 tokens after usage
      ];
      expect(realContextTokens(entries)).toBe(102);
    });

    it("anchors strictly after the latest compaction entry", () => {
      const entries = [
        assistantEntry("a-pre", "pre", 999), // pre-compaction usage ignored
        compactionEntry("cmp-1", { firstKeptEntryId: "a-pre" }),
        userEntry("u1", "aaaa"),
        assistantEntry("a-post", "post", 50),
        userEntry("u2", "bbbbbbbb"),
      ];
      expect(realContextTokens(entries)).toBe(52);
    });

    it("returns undefined with a compaction and no post-compaction assistant", () => {
      const entries = [
        assistantEntry("a-pre", "pre", 999),
        compactionEntry("cmp-1", { firstKeptEntryId: "a-pre" }),
        userEntry("u1", "after"),
      ];
      expect(realContextTokens(entries)).toBeUndefined();
    });

    it("returns undefined when only error/aborted assistant usage exists", () => {
      const entries = [
        assistantEntry("a1", "boom", 100, "error"),
        assistantEntry("a2", "cut", 200, "aborted"),
      ];
      expect(realContextTokens(entries)).toBeUndefined();
    });

    it("returns undefined when no usage exists anywhere", () => {
      const entries = [userEntry("u1", "one"), userEntry("u2", "two")];
      expect(realContextTokens(entries)).toBeUndefined();
    });
  });

  describe("rawTokensSinceLastCompaction (usage wiring)", () => {
    it("prefers provider usage plus trailing estimate after a compaction", () => {
      const entries = [
        assistantEntry("a-pre", "pre", 999),
        compactionEntry("cmp-1", { firstKeptEntryId: "a-pre" }),
        userEntry("u1", "aaaa"),
        assistantEntry("a-post", "post", 50),
        userEntry("u2", "bbbbbbbb"),
      ];
      expect(rawTokensSinceLastCompaction(entries)).toBe(52);
    });

    it("falls back to the chars/4 estimate when no valid usage exists", () => {
      const entries = [
        compactionEntry("cmp-1", { firstKeptEntryId: "raw-1" }),
        branchSummary("raw-1", "abcd"),
        branchSummary("raw-2", "efgh"),
      ];
      expect(rawTokensSinceLastCompaction(entries)).toBe(rawTokensAfterIndex(entries, 0));
    });
  });
});
