// Forked from pi-blackhole v0.6.0 tests/observer-system-entry-exclusion.test.ts (MIT, © 2026 k0valik).
/**
 * Observer-side exclusion of `role:"system"` message entries (#222).
 *
 * Pi persists system prompt state as `message` entries: a leading snapshot and
 * later `sections` patches as tools or prompt options change. They are provider
 * context, not conversation. Before this exclusion, token accounting counted
 * the leading system prompt toward `rawTokensSinceObservationCoverage` (firing
 * the observer on the first exchange of a fresh session), and the serialized
 * chunk rendered the entry through the tool-result fallback because its
 * `content` is empty and its text lives in `sections`.
 *
 * The cut lives at both observer source predicates: `isSourceEntry` in
 * `om/ledger/progress.ts` (accounting, chunk selection, coverage validation,
 * gauges) and the delivery path in `om/serialize.ts` (observer chunks).
 */
import { describe, expect, test } from "vitest";

import { observedPrefixIndex } from "../core/observation-boundary.js";
import {
  isSourceEntry,
  rawTokensAfterIndex,
  rawTokensSinceLastCompaction,
  rawTokensSinceObservationCoverage,
} from "../om/ledger/progress.js";
import type { Entry } from "../om/ledger/types.js";
import {
  isDeliveredSourceEntry,
  serializeBranchEntries,
  serializeSourceAddressedBranchEntries,
} from "../om/serialize.js";
import { estimateEntryTokens } from "../om/tokens.js";
import {
  branchSummary,
  observation,
  observationsRecordedEntry,
  rawMessage,
} from "./fixtures/session.js";

const TIMESTAMP = "2026-05-02T10:00:00.000Z";

// Pi 1.8+ shape: empty content, prompt text in structured sections. 800 + 800
// section chars price at 400 tokens under Pi's estimateTokens.
function systemPromptEntry(id = "sys-1"): Entry {
  return {
    type: "message",
    id,
    timestamp: TIMESTAMP,
    message: {
      role: "system",
      content: "",
      sections: { preamble: "p".repeat(800), tools: "t".repeat(800) },
    },
  };
}

function systemPatchEntry(id = "sys-2"): Entry {
  return {
    type: "message",
    id,
    timestamp: TIMESTAMP,
    message: {
      role: "system",
      content: "",
      sections: { tools: "patched tool declarations" },
    },
  };
}

describe("system message entries are not observer source entries", () => {
  test("a leading system prompt entry is excluded", () => {
    expect(isSourceEntry(systemPromptEntry())).toBe(false);
  });

  test("a mid-branch system prompt patch is excluded", () => {
    expect(isSourceEntry(systemPatchEntry())).toBe(false);
  });

  test("a user message remains a source entry", () => {
    expect(isSourceEntry(rawMessage("m-1", "conversation"))).toBe(true);
  });

  test("an assistant message remains a source entry", () => {
    expect(
      isSourceEntry(
        rawMessage("a-1", "", {
          message: { role: "assistant", content: [{ type: "text", text: "answer" }] },
        }),
      ),
    ).toBe(true);
  });

  test("a branch summary remains a source entry", () => {
    expect(isSourceEntry(branchSummary("bs-1", "summary text"))).toBe(true);
  });

  test("a message entry with null message data is not mistaken for system", () => {
    expect(isSourceEntry(rawMessage("m-null", "", { message: null }))).toBe(true);
  });

  test("a message entry with non-object message data is not mistaken for system", () => {
    expect(isSourceEntry(rawMessage("m-string", "", { message: "malformed" }))).toBe(true);
  });

  test("a message entry with no role is not mistaken for system", () => {
    expect(isSourceEntry(rawMessage("m-no-role", "", { message: {} }))).toBe(true);
  });
});

describe("system message entries are not delivered to observer chunks", () => {
  test("serializeBranchEntries omits a system prompt entry", () => {
    const text = serializeBranchEntries([
      systemPromptEntry(),
      rawMessage("m-1", "first turn"),
      branchSummary("bs-1", "summary"),
    ]);
    expect(text).toContain("first turn");
    expect(text).toContain("summary");
    expect(text).not.toContain("preamble");
    expect(text).not.toContain("[Tool result for undefined");
  });

  test("serializeBranchEntries omits a mid-branch system patch entry", () => {
    const text = serializeBranchEntries([
      rawMessage("m-1", "before patch"),
      systemPatchEntry(),
      rawMessage("m-2", "after patch"),
    ]);
    expect(text).toContain("before patch");
    expect(text).toContain("after patch");
    expect(text).not.toContain("patched tool declarations");
    expect(text).not.toContain("[Tool result for undefined");
  });

  test("isDeliveredSourceEntry rejects a system prompt entry", () => {
    expect(isDeliveredSourceEntry(systemPromptEntry())).toBe(false);
  });

  test("isDeliveredSourceEntry still accepts a user message", () => {
    expect(isDeliveredSourceEntry(rawMessage("m-1", "first turn"))).toBe(true);
  });

  test("isDeliveredSourceEntry still accepts a branch summary", () => {
    expect(isDeliveredSourceEntry(branchSummary("bs-1", "summary"))).toBe(true);
  });

  test("source-addressed chunk text omits a system prompt entry", () => {
    const result = serializeSourceAddressedBranchEntries([
      systemPromptEntry("sys-1"),
      rawMessage("m-1", "first turn"),
      branchSummary("bs-1", "summary"),
    ]);
    expect(result.text).toContain("first turn");
    expect(result.text).not.toContain("preamble");
    expect(result.text).not.toContain("[Source entry id: sys-1]");
  });

  test("source-addressed chunk metadata omits a system prompt entry", () => {
    const result = serializeSourceAddressedBranchEntries([
      systemPromptEntry("sys-1"),
      rawMessage("m-1", "first turn"),
      branchSummary("bs-1", "summary"),
    ]);
    expect(result.sourceEntryIds).toEqual(["m-1", "bs-1"]);
    expect(Object.keys(result.sourceEntryTimestamps).sort()).toEqual(["bs-1", "m-1"]);
  });
});

describe("system prompt weight stays out of observer and trigger accounting", () => {
  test("estimateEntryTokens still prices system prompt sections for provider capacity", () => {
    expect(estimateEntryTokens(systemPromptEntry())).toBe(400);
  });

  test("rawTokensAfterIndex excludes the system prompt weight", () => {
    const entries = [systemPromptEntry(), rawMessage("m-1", "x".repeat(400))];
    expect(rawTokensAfterIndex(entries, -1)).toBe(100);
  });

  test("rawTokensSinceObservationCoverage excludes the system prompt weight", () => {
    const entries = [systemPromptEntry(), rawMessage("m-1", "x".repeat(400))];
    expect(rawTokensSinceObservationCoverage(entries)).toBe(100);
  });

  test("rawTokensSinceLastCompaction excludes the system prompt weight", () => {
    const entries = [systemPromptEntry(), rawMessage("m-1", "x".repeat(400))];
    expect(rawTokensSinceLastCompaction(entries)).toBe(100);
  });

  test("coverage anchored at a real message still measures only later tokens", () => {
    const entries: Entry[] = [
      systemPromptEntry(),
      rawMessage("m-1", "covered turn"),
      observationsRecordedEntry("om-1", {
        observations: [observation("aaaaaaaaaaaa")],
        coversUpToId: "m-1",
      }),
      rawMessage("m-2", "y".repeat(400)),
    ];
    expect(rawTokensSinceObservationCoverage(entries)).toBe(100);
  });
});

describe("coverage boundary with system entries", () => {
  test("a legacy ranged marker anchored at the leading system prompt still validates", () => {
    const entries: Entry[] = [
      systemPromptEntry("sys-1"),
      rawMessage("m-1", "covered conversation"),
      observationsRecordedEntry("om-1", {
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["m-1"] })],
        coversFromId: "sys-1",
        coversUpToId: "m-1",
      }),
    ];
    expect(observedPrefixIndex(entries)).toBe(1);
  });

  test("a legacy ranged marker whose observation cites the system prompt still validates", () => {
    const entries: Entry[] = [
      systemPromptEntry("sys-1"),
      rawMessage("m-1", "covered conversation"),
      observationsRecordedEntry("om-1", {
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["sys-1"] })],
        coversFromId: "sys-1",
        coversUpToId: "m-1",
      }),
    ];
    expect(observedPrefixIndex(entries)).toBe(1);
  });

  test("a ranged marker anchored at a real message spans a mid-branch system patch", () => {
    const entries: Entry[] = [
      rawMessage("m-1", "first turn"),
      systemPatchEntry("sys-2"),
      rawMessage("m-2", "second turn"),
      observationsRecordedEntry("om-1", {
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["m-1", "m-2"] })],
        coversFromId: "m-1",
        coversUpToId: "m-2",
      }),
    ];
    expect(observedPrefixIndex(entries)).toBe(2);
  });

  test("a marker with an unknown coversFromId cannot validate", () => {
    const entries: Entry[] = [
      systemPromptEntry("sys-1"),
      rawMessage("m-1", "covered conversation"),
      observationsRecordedEntry("om-1", {
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["m-1"] })],
        coversFromId: "missing-entry",
        coversUpToId: "m-1",
      }),
    ];
    expect(observedPrefixIndex(entries)).toBe(-1);
  });

  test("a marker anchored at a mid-branch system patch cannot skip an earlier conversation entry", () => {
    const entries: Entry[] = [
      rawMessage("m-1", "uncovered first turn"),
      systemPatchEntry("sys-2"),
      rawMessage("m-2", "covered later turn"),
      observationsRecordedEntry("om-1", {
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["m-2"] })],
        coversFromId: "sys-2",
        coversUpToId: "m-2",
      }),
    ];
    expect(observedPrefixIndex(entries)).toBe(-1);
  });
});
