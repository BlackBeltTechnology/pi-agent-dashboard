// Forked from pi-blackhole v0.5.20 tests/session-ledger-types.test.ts (MIT, © 2026 k0valik).
/**
 * Session ledger type guards and builders — ported from upstream pi-observational-memory.
 *
 * Upstream: https://github.com/elpapi42/pi-observational-memory (tests/session-ledger-types.test.ts)
 * Ported with import path adjusted: session-ledger/ → om/ledger/.
 */

import { describe, expect, it } from "vitest";

import {
  buildObservationsDroppedData,
  buildObservationsRecordedData,
  buildObservationsUnanchoredData,
  buildReflectionsRecordedData,
  isMemoryDetails,
  isObservation,
  isObservationsDroppedData,
  isObservationsDroppedEntry,
  isObservationsRecordedData,
  isObservationsRecordedEntry,
  isObservationsUnanchoredData,
  isObservationsUnanchoredEntry,
  isReflection,
  isReflectionsRecordedData,
  isReflectionsRecordedEntry,
  OM_FOLDED,
  OM_OBSERVATIONS_DROPPED,
  OM_OBSERVATIONS_RECORDED,
  OM_OBSERVATIONS_UNANCHORED,
  OM_REFLECTIONS_RECORDED,
} from "../om/ledger/index.js";
import {
  memoryDetails,
  observation,
  observationsDroppedEntry,
  observationsRecordedEntry,
  oldV2CompactionDetails,
  oldV2ObservationEntry,
  reflection,
  reflectionsRecordedEntry,
} from "./fixtures/session.js";

describe("session-ledger V3 type guards and builders", () => {
  it("exports the V3 custom type constants", () => {
    expect(OM_OBSERVATIONS_RECORDED).toBe("om.observations.recorded");
    expect(OM_REFLECTIONS_RECORDED).toBe("om.reflections.recorded");
    expect(OM_OBSERVATIONS_DROPPED).toBe("om.observations.dropped");
    expect(OM_FOLDED).toBe("om.folded");
  });

  it("accepts valid V3 observation records and rejects observations without source ids", () => {
    expect(isObservation(observation("aaaaaaaaaaaa"))).toBe(true);
    expect(isObservation({ ...observation("bbbbbbbbbbbb"), sourceEntryIds: [] })).toBe(false);
    expect(
      isObservation({
        ...observation("cccccccccccc"),
        sourceEntryIds: undefined,
      }),
    ).toBe(false);
    expect(isObservation({ ...observation("dddddddddddd"), tokenCount: undefined })).toBe(false);
  });

  it("accepts valid V3 reflection records", () => {
    expect(isReflection(reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"]))).toBe(true);
    expect(
      isReflection({
        ...reflection("ffffffffffff"),
        supportingObservationIds: undefined,
      }),
    ).toBe(false);
    expect(isReflection({ ...reflection("111111111111"), tokenCount: undefined })).toBe(false);
  });

  it("accepts an optional relevance marker and rejects invalid relevance values", () => {
    expect(isReflection({ ...reflection("121212121212"), relevance: "critical" })).toBe(true);
    expect(isReflection({ ...reflection("131313131313"), relevance: "high" })).toBe(true);
    expect(isReflection({ ...reflection("141414141414"), relevance: undefined })).toBe(true);
    expect(isReflection({ ...reflection("151515151515"), relevance: "urgent" })).toBe(false);
    expect(isReflection({ ...reflection("161616161616"), relevance: "" })).toBe(false);
  });

  it("accepts non-empty V3 ledger entry data", () => {
    const obsData = {
      observations: [observation("aaaaaaaaaaaa")],
      coversUpToId: "raw-1",
    };
    const refData = {
      reflections: [reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])],
      coversUpToId: "raw-2",
    };
    const dropData = {
      observationIds: ["aaaaaaaaaaaa"],
      coversUpToId: "ref-entry-1",
    };

    expect(isObservationsRecordedData(obsData)).toBe(true);
    expect(isReflectionsRecordedData(refData)).toBe(true);
    expect(isObservationsDroppedData(dropData)).toBe(true);
  });

  it("rejects empty ledger entry data so no empty progress entries can be appended", () => {
    expect(isObservationsRecordedData({ observations: [], coversUpToId: "raw-1" })).toBe(false);
    expect(isReflectionsRecordedData({ reflections: [], coversUpToId: "raw-1" })).toBe(false);
    expect(isObservationsDroppedData({ observationIds: [], coversUpToId: "raw-1" })).toBe(false);
  });

  it("builders return undefined for empty arrays and data for non-empty arrays", () => {
    expect(buildObservationsRecordedData([], "raw-1")).toBeUndefined();
    expect(buildReflectionsRecordedData([], "raw-1")).toBeUndefined();
    expect(buildObservationsDroppedData([], "raw-1")).toBeUndefined();

    expect(buildObservationsRecordedData([observation("aaaaaaaaaaaa")], "raw-1")).toEqual({
      observations: [observation("aaaaaaaaaaaa")],
      coversUpToId: "raw-1",
    });
    expect(
      buildReflectionsRecordedData([reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])], "raw-1"),
    ).toEqual({
      reflections: [reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])],
      coversUpToId: "raw-1",
    });
    expect(buildObservationsDroppedData(["aaaaaaaaaaaa"], "ref-entry-1")).toEqual({
      observationIds: ["aaaaaaaaaaaa"],
      coversUpToId: "ref-entry-1",
    });
  });

  it("recognizes V3 memory entries", () => {
    expect(
      isObservationsRecordedEntry(
        observationsRecordedEntry("om-aaaaaaaaaaaa", {
          observations: [observation("aaaaaaaaaaaa")],
          coversUpToId: "raw-1",
        }),
      ),
    ).toBe(true);
    expect(
      isReflectionsRecordedEntry(
        reflectionsRecordedEntry("om-eeeeeeeeeeee", {
          reflections: [reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])],
          coversUpToId: "raw-1",
        }),
      ),
    ).toBe(true);
    expect(
      isObservationsDroppedEntry(
        observationsDroppedEntry("om-drop-1", {
          observationIds: ["aaaaaaaaaaaa"],
          coversUpToId: "om-eeeeeeeeeeee",
        }),
      ),
    ).toBe(true);
  });

  it("accepts flat V3 folded memory details", () => {
    expect(
      isMemoryDetails(
        memoryDetails({
          fullFold: true,
          observations: [observation("aaaaaaaaaaaa")],
          reflections: [reflection("eeeeeeeeeeee", ["aaaaaaaaaaaa"])],
        }),
      ),
    ).toBe(true);
  });

  it("ignores old V2 observation entries and old V2 compaction details", () => {
    expect(isObservationsRecordedEntry(oldV2ObservationEntry("v2-entry"))).toBe(false);
    expect(isMemoryDetails(oldV2CompactionDetails())).toBe(false);
  });

  it("exports the unanchored observations key for coverage-inert facts", () => {
    expect(OM_OBSERVATIONS_UNANCHORED).toBe("om.observations.unanchored");
  });

  it("accepts unanchored observation data without a coverage claim", () => {
    expect(isObservationsUnanchoredData({ observations: [observation("aaaaaaaaaaaa")] })).toBe(
      true,
    );
    expect(isObservationsUnanchoredData({ observations: [] })).toBe(false);
    expect(
      isObservationsUnanchoredData({
        observations: [{ ...observation("bbbbbbbbbbbb"), sourceEntryIds: [] }],
      }),
    ).toBe(false);
    // Separation pin: recorded data without a coverage point is not valid
    // recorded data — an unanchored batch must never pass as coverage.
    expect(isObservationsRecordedData({ observations: [observation("aaaaaaaaaaaa")] })).toBe(false);
  });

  it("builds unanchored data for non-empty arrays only", () => {
    expect(buildObservationsUnanchoredData([])).toBeUndefined();
    expect(buildObservationsUnanchoredData([observation("aaaaaaaaaaaa")])).toEqual({
      observations: [observation("aaaaaaaaaaaa")],
    });
  });

  it("recognizes unanchored memory entries and rejects them as recorded entries", () => {
    const entry = {
      type: "custom",
      id: "om-unanchored-1",
      customType: "om.observations.unanchored",
      data: { observations: [observation("aaaaaaaaaaaa")] },
    };
    expect(isObservationsUnanchoredEntry(entry as any)).toBe(true);
    expect(isObservationsRecordedEntry(entry as any)).toBe(false);
  });
});
