// Forked from pi-blackhole v0.6.0 tests/projection.test.ts (MIT, © 2026 k0valik).
/**
 * Ledger projection tests.
 *
 * Covers: fullProjection, visibleProjection, buildCompactionProjection,
 * diffProjection, latestFullFoldBoundaryId.
 *
 * Observations/Reflections need 12-char hex IDs.
 * coversUpToId must reference an actual entry ID in the entries array.
 */

import { describe, expect, it } from "vitest";
import type { Entry, Observation, Reflection } from "../om/ledger/types.js";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeEntry(
  id: string,
  type: string = "message",
  overrides: Record<string, unknown> = {},
): Entry {
  return { id, type, ...overrides } as Entry;
}

function hexId(label: string): string {
  const raw = Array.from(label).reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0);
  return Math.abs(raw).toString(16).padStart(12, "0").slice(0, 12);
}

function makeObservation(id: string, overrides: Partial<Observation> = {}): Observation {
  return {
    id,
    content: `Content ${id}`,
    timestamp: "2026-01-01 12:00",
    relevance: "medium" as const,
    sourceEntryIds: ["aaaaaaaaaaaa"],
    tokenCount: 100,
    ...overrides,
  };
}

function makeReflection(id: string, overrides: Partial<Reflection> = {}): Reflection {
  return {
    id,
    content: `Reflection ${id}`,
    supportingObservationIds: ["aaaaaaaaaaaa"],
    tokenCount: 200,
    ...overrides,
  };
}

function recordEntry(id: string, observations: Observation[], coversUpToId: string): Entry {
  return makeEntry(id, "custom", {
    customType: "om.observations.recorded",
    data: { observations, coversUpToId },
  });
}

function reflectEntry(id: string, reflections: Reflection[], coversUpToId: string): Entry {
  return makeEntry(id, "custom", {
    customType: "om.reflections.recorded",
    data: { reflections, coversUpToId },
  });
}

function unanchoredEntry(id: string, observations: Observation[]): Entry {
  return makeEntry(id, "custom", {
    customType: "om.observations.unanchored",
    data: { observations },
  });
}

function compactionEntry(id: string, firstKeptEntryId: string, details?: unknown): Entry {
  return makeEntry(id, "compaction", { firstKeptEntryId, details });
}

/** A "source" entry (message) that serves as a coverage boundary */
function src(id: string): Entry {
  return makeEntry(id, "message", {
    message: { role: "user", content: "test" },
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("fullProjection", () => {
  it("returns empty projection when no memory entries", async () => {
    const { fullProjection } = await import("../om/ledger/projection.js");
    const result = fullProjection([]);
    expect(result.observations).toEqual([]);
    expect(result.reflections).toEqual([]);
  });

  it("returns all observations and reflections up to tip", async () => {
    const { fullProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-a"));
    const obs2 = makeObservation(hexId("obs-b"));
    const ref1 = makeReflection(hexId("ref-a"));
    const entries: Entry[] = [
      src("boundary-001"),
      recordEntry("e1", [obs1, obs2], "boundary-001"),
      src("boundary-002"),
      reflectEntry("e2", [ref1], "boundary-002"),
    ];
    const result = fullProjection(entries);
    expect(result.observations).toHaveLength(2);
    expect(result.reflections).toHaveLength(1);
  });

  it("respects upToEntryId boundary", async () => {
    const { fullProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-before"));
    const obs2 = makeObservation(hexId("obs-after"));
    const entries: Entry[] = [
      src("boundary-before"),
      recordEntry("e1", [obs1], "boundary-before"),
      src("boundary-mid"), // folding stops here
      src("boundary-after"),
      recordEntry("e2", [obs2], "boundary-after"),
    ];
    const result = fullProjection(entries, "boundary-mid");
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].id).toBe(obs1.id);
  });

  it("includes unanchored observations so future runs see kept tail facts", async () => {
    const { fullProjection } = await import("../om/ledger/projection.js");
    const kept = makeObservation(hexId("kept-tail"), { sourceEntryIds: ["src-tail"] });
    const entries: Entry[] = [
      src("src-head"),
      src("src-tail"),
      unanchoredEntry("e-unanchored", [kept]),
    ];
    const result = fullProjection(entries);
    expect(result.observations.map((o) => o.id)).toEqual([kept.id]);
  });

  it("excludes an unanchored marker positioned after the boundary", async () => {
    const { fullProjection } = await import("../om/ledger/projection.js");
    const kept = makeObservation(hexId("kept-tail"), { sourceEntryIds: ["src-tail"] });
    const entries: Entry[] = [
      src("boundary-mid"), // folding stops here
      src("src-tail"),
      unanchoredEntry("e-unanchored", [kept]),
    ];
    const result = fullProjection(entries, "boundary-mid");
    expect(result.observations).toEqual([]);
  });
});

describe("visibleProjection", () => {
  it("returns empty when no compaction details", async () => {
    const { visibleProjection } = await import("../om/ledger/projection.js");
    const result = visibleProjection([]);
    expect(result.observations).toEqual([]);
    expect(result.reflections).toEqual([]);
  });

  it("returns from latest compaction details", async () => {
    const { visibleProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-a"));
    const ref1 = makeReflection(hexId("ref-a"));
    const entries: Entry[] = [
      src("boundary-001"),
      recordEntry("e1", [obs1], "boundary-001"),
      src("boundary-002"),
      reflectEntry("e2", [ref1], "boundary-002"),
      compactionEntry("c1", "boundary-001", {
        type: "om.folded",
        version: 1,
        fullFold: false,
        observations: [obs1],
        reflections: [ref1],
      }),
    ];
    const result = visibleProjection(entries);
    expect(result.observations).toHaveLength(1);
    expect(result.reflections).toHaveLength(1);
  });
});

describe("buildCompactionProjection", () => {
  it("builds projection for compaction (coversUpToId at firstKeptEntryId)", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-a"));
    const obs2 = makeObservation(hexId("obs-b"));
    const ref1 = makeReflection(hexId("ref-a"));
    // In buildCompactionProjection, observations are those whose coversUpToId
    // is AT or BEFORE firstKeptEntryId. So coversUpToId must reference an entry
    // whose index <= index of firstKeptEntryId.
    const entries: Entry[] = [
      src("kept-entry"), // index 0 = firstKeptEntryId
      recordEntry("e1", [obs1, obs2], "kept-entry"), // coversUpToId at index 0 ✓
      src("after-entry"),
      reflectEntry("e2", [ref1], "after-entry"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
    });
    expect(result.observations).toHaveLength(2);
    expect(result.observations[0].id).toBe(obs1.id);
    expect(result.observations[1].id).toBe(obs2.id);
    // Reflections are excluded from normal projection (only in full fold)
    expect(result.reflections).toHaveLength(0);
    expect(result.fullFold).toBe(false);
  });

  it("triggers full fold when observations pool exceeds threshold", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs = makeObservation(hexId("big-obs"), { tokenCount: 25_000 });
    const entries: Entry[] = [src("kept-entry"), recordEntry("e1", [obs], "kept-entry")];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
    });
    expect(result.fullFold).toBe(true);
  });

  it("includes details object with fold metadata", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs = makeObservation(hexId("obs-details"));
    const ref = makeReflection(hexId("ref-details"));
    const entries: Entry[] = [
      src("kept-entry"),
      src("boundary-001"),
      recordEntry("e1", [obs], "boundary-001"),
      src("boundary-002"),
      reflectEntry("e2", [ref], "boundary-002"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
    });
    expect(result.details).toBeDefined();
    expect(result.details.type).toBe("om.folded");
    expect(result.details.version).toBe(1);
    expect(result.details.observations).toEqual(result.observations);
    expect(result.details.reflections).toEqual(result.reflections);
  });
});

describe('buildCompactionProjection — compact-all (firstKeptEntryId="")', () => {
  function dropEntry(id: string, observationIds: string[], coversUpToId: string): Entry {
    return makeEntry(id, "custom", {
      customType: "om.observations.dropped",
      data: { observationIds, coversUpToId },
    });
  }

  it("folds all observations and reflections up to the tip", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-compact-all-a"));
    const obs2 = makeObservation(hexId("obs-compact-all-b"));
    const ref1 = makeReflection(hexId("ref-compact-all-a"));
    const entries: Entry[] = [
      src("boundary-001"),
      recordEntry("e1", [obs1, obs2], "boundary-001"),
      src("boundary-002"),
      reflectEntry("e2", [ref1], "boundary-002"),
    ];
    const result = buildCompactionProjection(entries, "", {
      observationsPoolMaxTokens: 20_000,
    });
    // #313: compact-all must fold up to tip, not to index -1.
    expect(result.observations).toHaveLength(2);
    expect(result.observations[0].id).toBe(obs1.id);
    expect(result.observations[1].id).toBe(obs2.id);
    expect(result.reflections).toHaveLength(1);
    expect(result.reflections[0].id).toBe(ref1.id);
    expect(result.fullFold).toBe(false);
    expect(result.details.observations).toEqual(result.observations);
    expect(result.details.reflections).toEqual(result.reflections);
  });

  it("still excludes dropped observations on compact-all", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const kept = makeObservation(hexId("obs-compact-all-kept"));
    const dropped = makeObservation(hexId("obs-compact-all-dropped"));
    const entries: Entry[] = [
      src("boundary-001"),
      recordEntry("e1", [kept, dropped], "boundary-001"),
      dropEntry("e2", [dropped.id], "boundary-001"),
    ];
    const result = buildCompactionProjection(entries, "", {
      observationsPoolMaxTokens: 20_000,
    });
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].id).toBe(kept.id);
  });

  it("triggers full fold and caps observations when pool exceeds budget", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const bigHigh = makeObservation(hexId("obs-compact-all-big-high"), {
      relevance: "high" as const,
      tokenCount: 25_000,
    });
    const bigMedium = makeObservation(hexId("obs-compact-all-big-med"), {
      relevance: "medium" as const,
      tokenCount: 25_000,
    });
    const ref1 = makeReflection(hexId("ref-compact-all-big"));
    const entries: Entry[] = [
      src("boundary-001"),
      recordEntry("e1", [bigHigh, bigMedium], "boundary-001"),
      reflectEntry("e2", [ref1], "boundary-001"),
    ];
    // tokenCount (25_000 each) triggers the full-fold check against the
    // pool budget; the cap itself uses rendered summary-line tokens (~15),
    // so a 20-token budget keeps the high-relevance observation and drops
    // the medium one.
    const result = buildCompactionProjection(entries, "", {
      observationsPoolMaxTokens: 20,
    });
    expect(result.fullFold).toBe(true);
    // Cap keeps the high-relevance observation, drops the medium one.
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].id).toBe(bigHigh.id);
    // Reflections still survive the compact-all fold.
    expect(result.reflections).toHaveLength(1);
    expect(result.reflections[0].id).toBe(ref1.id);
    expect(result.details.fullFold).toBe(true);
  });

  it("includes all reflections up to tip on compact-all (ignores prior full-fold)", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-compact-all-prior-obs"));
    const refBefore = makeReflection(hexId("ref-compact-all-prior-before"));
    const refAfter = makeReflection(hexId("ref-compact-all-prior-after"));
    // Prior full-fold compaction at "full-fold-entry". compact-all ("") folds
    // both observations AND reflections to the tip — the prior full-fold
    // boundary is ignored because compactAll overrides the maintenance
    // boundary unconditionally.
    const entries: Entry[] = [
      src("full-fold-entry"),
      compactionEntry("c1", "full-fold-entry", {
        type: "om.folded",
        version: 1,
        fullFold: true,
        observations: [],
        reflections: [],
      }),
      src("after-full-fold"),
      recordEntry("e1", [obs1], "after-full-fold"),
      reflectEntry("e2", [refBefore], "full-fold-entry"),
      reflectEntry("e3", [refAfter], "after-full-fold"),
    ];
    const result = buildCompactionProjection(entries, "", {
      observationsPoolMaxTokens: 20_000,
    });
    // Observations: compact-all folds to tip → all observations included.
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].id).toBe(obs1.id);
    // Reflections: compact-all uses tipBoundary for maintenanceBoundary,
    // so ALL reflections up to the tip are included (prior full-fold
    // boundary is ignored in this mode).
    expect(result.reflections).toHaveLength(2);
    expect(result.reflections[0].id).toBe(refBefore.id);
    expect(result.reflections[1].id).toBe(refAfter.id);
    expect(result.fullFold).toBe(false);
  });

  it("includes reflections with fullFoldAlways on compact-all", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-compact-all-ffa-obs"));
    const ref1 = makeReflection(hexId("ref-compact-all-ffa-ref"));
    // No prior full-fold. compact-all + fullFoldAlways: true should include
    // reflections (tipBoundary used for maintenanceBoundary).
    const entries: Entry[] = [
      src("boundary-001"),
      recordEntry("e1", [obs1], "boundary-001"),
      src("boundary-002"),
      reflectEntry("e2", [ref1], "boundary-002"),
    ];
    const result = buildCompactionProjection(entries, "", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: true,
    });
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].id).toBe(obs1.id);
    expect(result.reflections).toHaveLength(1);
    expect(result.reflections[0].id).toBe(ref1.id);
    expect(result.fullFold).toBe(false);
  });
});

describe("diffProjection", () => {
  it("diffs two projections", async () => {
    const { diffProjection } = await import("../om/ledger/projection.js");
    const visible = {
      observations: [makeObservation("aaaaaaaaaaaa")],
      reflections: [makeReflection("bbbbbbbbbbbb")],
    };
    const full = {
      observations: [
        makeObservation("aaaaaaaaaaaa"),
        makeObservation("cccccccccccc"), // only in full
      ],
      reflections: [makeReflection("bbbbbbbbbbbb")],
    };
    const result = diffProjection(visible, full);
    expect(result.observationsOnlyInFull).toHaveLength(1);
    expect(result.observationsOnlyInFull[0].id).toBe("cccccccccccc");
    expect(result.reflectionsOnlyInFull).toHaveLength(0);
  });
});

describe("latestFullFoldBoundaryId", () => {
  it("returns firstKeptEntryId of latest full-fold compaction", async () => {
    const { latestFullFoldBoundaryId } = await import("../om/ledger/projection.js");
    const entries: Entry[] = [
      src("src0000000001"),
      compactionEntry("c1", "src0000000001", {
        type: "om.folded",
        version: 1,
        fullFold: true,
        observations: [],
        reflections: [],
      }),
      src("src0000000002"),
    ];
    const result = latestFullFoldBoundaryId(entries);
    expect(result).toBe("src0000000001");
  });

  it("returns undefined when no full-fold compaction", async () => {
    const { latestFullFoldBoundaryId } = await import("../om/ledger/projection.js");
    const entries: Entry[] = [compactionEntry("c1", "src0000000001")];
    const result = latestFullFoldBoundaryId(entries);
    expect(result).toBeUndefined();
  });
});

// ── fullFoldAlways ────────────────────────────────────────────────────────

describe("buildCompactionProjection — fullFoldAlways", () => {
  it("includes reflections when no full-fold exists and fullFoldAlways is true", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-a"));
    const ref1 = makeReflection(hexId("ref-a"));
    // No prior full-fold compaction in the entries.
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [obs1], "kept-entry"),
      reflectEntry("e2", [ref1], "kept-entry"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: true,
    });
    // Observations are always included via the observation boundary.
    expect(result.observations).toHaveLength(1);
    // With fullFoldAlways, reflections should also survive using the
    // observation boundary as the maintenance boundary.
    expect(result.reflections).toHaveLength(1);
    expect(result.reflections[0].id).toBe(ref1.id);
  });

  it("excludes reflections when no full-fold exists and fullFoldAlways is false", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-a"));
    const ref1 = makeReflection(hexId("ref-a"));
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [obs1], "kept-entry"),
      reflectEntry("e2", [ref1], "kept-entry"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: false,
    });
    expect(result.observations).toHaveLength(1);
    // Old behavior: none boundary excludes all reflections.
    expect(result.reflections).toHaveLength(0);
  });

  it("still uses full-fold boundary when one exists, regardless of fullFoldAlways", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs1 = makeObservation(hexId("obs-a"));
    const ref1 = makeReflection(hexId("ref-a"));
    const entries: Entry[] = [
      src("full-fold-entry"),
      compactionEntry("c1", "full-fold-entry", {
        type: "om.folded",
        version: 1,
        fullFold: true,
        observations: [],
        reflections: [],
      }),
      src("kept-entry"),
      recordEntry("e2", [obs1], "kept-entry"),
      // coversUpToId is at the full-fold boundary, so this reflection
      // should be included when the full-fold boundary is used.
      reflectEntry("e3", [ref1], "full-fold-entry"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: true,
    });
    expect(result.reflections).toHaveLength(1);
    expect(result.reflections[0].id).toBe(ref1.id);
  });

  it("excludes reflections after the full-fold boundary even with fullFoldAlways", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const ref1 = makeReflection(hexId("ref-after"));
    const entries: Entry[] = [
      src("full-fold-entry"),
      compactionEntry("c1", "full-fold-entry", {
        type: "om.folded",
        version: 1,
        fullFold: true,
        observations: [],
        reflections: [],
      }),
      src("kept-entry"),
      // This reflection coversUpToId is AFTER the full-fold boundary,
      // so it must NOT be included.
      reflectEntry("e3", [ref1], "kept-entry"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: true,
    });
    expect(result.reflections).toHaveLength(0);
  });
});

describe("buildCompactionProjection observation cap gate (#69)", () => {
  const tinyId = (i: number): string => i.toString(16).padStart(12, "0");

  it("applies the cap when rendered lines exceed the budget even if content tokens do not", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    // Content sums to 19,000 (under budget) but rendered lines add id/timestamp/
    // relevance overhead, pushing the real output over 20,000.
    const observations = Array.from({ length: 500 }, (_, i) =>
      makeObservation(tinyId(i + 1), {
        content: "z".repeat(150),
        relevance: "low" as const,
        tokenCount: Math.ceil(150 / 4),
      }),
    );
    const entries: Entry[] = [src("pad"), recordEntry("rec", observations, "pad")];
    const result = buildCompactionProjection(entries, "pad", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: true,
    });
    expect(result.observations.length).toBeLessThan(500);
  });

  it("keeps the capped observation output within the budget", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const { observationToSummaryLine } = await import("../om/ledger/render-summary.js");
    const observations = Array.from({ length: 500 }, (_, i) =>
      makeObservation(tinyId(i + 1), {
        content: "z".repeat(150),
        relevance: "low" as const,
        tokenCount: Math.ceil(150 / 4),
      }),
    );
    const entries: Entry[] = [src("pad"), recordEntry("rec", observations, "pad")];
    const result = buildCompactionProjection(entries, "pad", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: true,
    });
    const rendered = result.observations.reduce(
      (total, o) => total + Math.ceil(observationToSummaryLine(o).length / 4),
      0,
    );
    expect(rendered).toBeLessThanOrEqual(20_000);
  });
});

describe("buildCompactionProjection reflection cap (#69)", () => {
  const bigReflections = (count: number): Reflection[] =>
    Array.from({ length: count }, (_, i) => {
      const id = (i + 1).toString(16).padStart(12, "0");
      return makeReflection(id, { content: "r".repeat(400) });
    });

  const reflectEntries = (reflections: Reflection[]): Entry[] => [
    src("pad"),
    reflectEntry("rec", reflections, "pad"),
  ];

  it("caps reflections newest-first to reflectionsPoolMaxTokens", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    // Each reflection renders to ~104 tokens; budget 350 fits the newest three.
    const reflections = bigReflections(10);
    const result = buildCompactionProjection(reflectEntries(reflections), "pad", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens: 350,
      fullFoldAlways: true,
    });
    expect(result.reflections.map((r) => r.id)).toEqual(reflections.slice(-3).map((r) => r.id));
  });

  it("leaves reflections uncapped when reflectionsPoolMaxTokens is unset", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const reflections = bigReflections(10);
    const result = buildCompactionProjection(reflectEntries(reflections), "pad", {
      observationsPoolMaxTokens: 20_000,
      fullFoldAlways: true,
    });
    expect(result.reflections).toHaveLength(10);
  });

  it("leaves reflections uncapped when reflectionsPoolMaxTokens is 0", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const reflections = bigReflections(10);
    const result = buildCompactionProjection(reflectEntries(reflections), "pad", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens: 0,
      fullFoldAlways: true,
    });
    expect(result.reflections).toHaveLength(10);
  });

  it("stores capped reflections in details matching the projection", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const reflections = bigReflections(10);
    const result = buildCompactionProjection(reflectEntries(reflections), "pad", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens: 350,
      fullFoldAlways: true,
    });
    expect(result.details.reflections.map((r) => r.id)).toEqual(
      result.reflections.map((r) => r.id),
    );
  });
});

describe("bounded compaction snapshots", () => {
  it.each([100, 0])(
    "caps rendered output on normal/full-fold paths (stored tokens %i)",
    async (stored) => {
      const { buildCompactionProjection, fullProjection, visibleProjection } =
        await import("../om/ledger/projection.js");
      const { observationToSummaryLine, reflectionToSummaryLine } =
        await import("../om/ledger/render-summary.js");
      const { estimateStringTokens } = await import("../om/tokens.js");
      const observations = Array.from({ length: 180 }, (_, i) =>
        makeObservation(i.toString(16).padStart(12, "0"), {
          content: "x".repeat(420),
          tokenCount: stored,
          relevance: "high",
        }),
      );
      const refs = [
        makeReflection("aaaaaaaaaaaa", { content: "x".repeat(20000) }),
        makeReflection("bbbbbbbbbbbb", { content: "y".repeat(20000) }),
      ];
      const entries = [
        src("kept"),
        recordEntry("o", observations, "kept"),
        reflectEntry("r", refs, "kept"),
      ];
      const before = structuredClone(entries);
      const budget = stored ? 20000 : 1000;
      const result = buildCompactionProjection(entries, "kept", {
        observationsPoolMaxTokens: budget,
        reflectionsPoolMaxTokens: 8000,
        fullFoldAlways: true,
      });
      expect(result.fullFold).toBe(false);
      expect(
        estimateStringTokens(observations.map((item) => observationToSummaryLine(item)).join("\n")),
      ).toBeGreaterThan(20000);
      expect(
        estimateStringTokens(result.observations.map((item) => observationToSummaryLine(item)).join("\n")),
      ).toBeLessThanOrEqual(budget);
      expect(
        estimateStringTokens(result.reflections.map((item) => reflectionToSummaryLine(item)).join("\n")),
      ).toBeLessThanOrEqual(8000);
      expect(result.reflections).toEqual([refs[1]]);
      expect(result.details.observations).toEqual(result.observations);
      expect(result.details.reflections).toEqual(result.reflections);
      const full = buildCompactionProjection(entries, "kept", {
        observationsPoolMaxTokens: 100,
        reflectionsPoolMaxTokens: 8000,
        fullFoldAlways: true,
      });
      expect(full.fullFold).toBe(stored > 0);
      expect(
        estimateStringTokens(full.observations.map((item) => observationToSummaryLine(item)).join("\n")),
      ).toBeLessThanOrEqual(100);
      expect(full.reflections).toEqual([refs[1]]);
      expect(fullProjection(entries).observations).toEqual(observations);
      // No implicit reflection cap for explicit view lookups.
      const checkpoint = compactionEntry("c", "kept", {
        ...result.details,
        fullFold: true,
      });
      expect(visibleProjection([...entries, checkpoint], "kept").reflections).toEqual(refs);
      expect(entries).toEqual(before);
    },
  );

  it.each([false, true])(
    "compact-all retains eligible memory and drops, fullFoldAlways=%s",
    async (fullFoldAlways) => {
      const { buildCompactionProjection, latestFullFoldBoundaryId } =
        await import("../om/ledger/projection.js");
      const obs = makeObservation("aaaaaaaaaaaa");
      const dropped = makeObservation("bbbbbbbbbbbb");
      const ref = makeReflection("cccccccccccc");
      const entries = [
        src("old"),
        recordEntry("o", [obs, dropped], "old"),
        reflectEntry("r", [ref], "old"),
        makeEntry("drop", "custom", {
          customType: "om.observations.dropped",
          data: { observationIds: [dropped.id], coversUpToId: "old" },
        }),
      ];
      const config = {
        observationsPoolMaxTokens: 20000,
        reflectionsPoolMaxTokens: 8000,
        fullFoldAlways,
      };
      const initial = buildCompactionProjection(entries, "", config);
      expect(initial.observations).toEqual([obs]);
      expect(initial.reflections).toEqual([ref]);
      const checkpoint = compactionEntry("checkpoint", "", {
        ...initial.details,
        fullFold: true,
      });
      const laterRef = makeReflection("dddddddddddd");
      const later = [...entries, checkpoint, src("new"), reflectEntry("r2", [laterRef], "new")];
      expect(latestFullFoldBoundaryId(later)).toBe("checkpoint");
      expect(buildCompactionProjection(later, "new", config).reflections).toEqual([ref]);
      expect(buildCompactionProjection(later, "", config).reflections).toEqual([ref, laterRef]);
      const unknown = buildCompactionProjection(entries, "missing", config);
      expect(unknown.observations).toEqual([]);
      expect(unknown.reflections).toEqual([]);
      const fullFold = buildCompactionProjection(entries, "", {
        ...config,
        observationsPoolMaxTokens: 50,
      });
      expect(fullFold.fullFold).toBe(true);
      expect(fullFold.observations).toEqual([obs]);
      expect(fullFold.reflections).toEqual([ref]);
    },
  );
});

// ── #208: priority tiering in the bounded reflection pool ──────────────────

describe("buildCompactionProjection — priority reflection tiering", () => {
  async function lineTokens(reflections: Reflection[]): Promise<number> {
    const mod = await import("../om/ledger/render-summary.js");
    const tokens = await import("../om/tokens.js");
    return tokens.estimateStringTokens(reflections.map((item) => mod.reflectionToSummaryLine(item)).join("\n"));
  }

  it("preserves a live user-restriction reflection when ordinary reflections fill the pool (#208 repro)", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const restrictionObs = makeObservation(hexId("obs-restriction"), {
      relevance: "high" as const,
    });
    const restrictionRef = makeReflection(hexId("ref-restriction"), {
      content: "User decided: do not publish the test draft",
      supportingObservationIds: [restrictionObs.id],
    });
    const ordinaryRefs = Array.from({ length: 18 }, (_, i) =>
      makeReflection(hexId(`ref-ordinary-${i}`), { content: `ordinary ${i}` }),
    );
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [restrictionObs], "kept-entry"),
      reflectEntry("e2", [restrictionRef, ...ordinaryRefs], "kept-entry"),
    ];
    // Pool fits the restriction line twice (half-pool reserve) plus three
    // ordinary lines.
    const reflectionsPoolMaxTokens =
      (await lineTokens([restrictionRef, restrictionRef])) +
      (await lineTokens(ordinaryRefs.slice(0, 3)));
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens,
      fullFoldAlways: true,
    });
    const ids = result.reflections.map((r) => r.id);
    expect(ids).toContain(restrictionRef.id);
    expect(ids).toContain(ordinaryRefs[17]!.id);
    expect(ids).toContain(ordinaryRefs[15]!.id);
    expect(ids).not.toContain(ordinaryRefs[0]!.id);
    expect(result.priorityOverflow).toEqual([]);
    expect(result.details.reflections).toEqual(result.reflections);
  });

  it("does not promote a reflection whose supporting observation was superseded", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const staleObs = makeObservation(hexId("obs-stale"), { relevance: "high" as const });
    const replacementObs = makeObservation(hexId("obs-replacement"), {
      relevance: "medium" as const,
      supersedes: [staleObs.id],
    });
    const staleRef = makeReflection(hexId("ref-stale"), {
      content: "User decided: do not publish the test draft",
      supportingObservationIds: [staleObs.id],
    });
    const ordinaryRefs = Array.from({ length: 4 }, (_, i) =>
      makeReflection(hexId(`ref-live-ordinary-${i}`), { content: `ordinary ${i}` }),
    );
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [staleObs], "kept-entry"),
      recordEntry("e2", [replacementObs], "kept-entry"),
      reflectEntry("e3", [staleRef, ...ordinaryRefs], "kept-entry"),
    ];
    // Pool fits the stale line twice plus one ordinary line: a buggy
    // promotion of the superseded-support reflection would place it in the
    // reserve ahead of ordinary reflections.
    const reflectionsPoolMaxTokens = await lineTokens([staleRef, staleRef, ordinaryRefs[0]!]);
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens,
      fullFoldAlways: true,
    });
    // Precondition: the superseded observation left the projection.
    expect(result.observations.map((o) => o.id)).not.toContain(staleObs.id);
    const ids = result.reflections.map((r) => r.id);
    expect(ids).not.toContain(staleRef.id);
    expect(ids).toContain(ordinaryRefs[3]!.id);
    expect(result.priorityOverflow).toEqual([]);
  });

  it("reports priority reflections that cannot fit the whole pool", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const criticalObs = makeObservation(hexId("obs-critical-fit"), {
      relevance: "critical" as const,
    });
    const fatRef = makeReflection(hexId("ref-fat"), {
      content: `fat restriction ${"x".repeat(400)}`,
      supportingObservationIds: [criticalObs.id],
    });
    const ordinaryRef = makeReflection(hexId("ref-small-fit"), { content: "ordinary 0" });
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [criticalObs], "kept-entry"),
      reflectEntry("e2", [fatRef, ordinaryRef], "kept-entry"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens: 50,
      fullFoldAlways: true,
    });
    expect(result.reflections.map((r) => r.id)).toEqual([ordinaryRef.id]);
    expect(result.priorityOverflow.map((r) => r.id)).toEqual([fatRef.id]);
    expect(result.details.reflections).toEqual(result.reflections);
  });

  it("applies the priority tiering on the full-fold path", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const restrictionObs = makeObservation(hexId("obs-fold-restriction"), {
      relevance: "critical" as const,
      tokenCount: 100,
    });
    const bigObs = makeObservation(hexId("obs-fold-big"), { tokenCount: 25_000 });
    const restrictionRef = makeReflection(hexId("ref-fold-restriction"), {
      content: "User decided: do not publish the test draft",
      supportingObservationIds: [restrictionObs.id],
    });
    const ordinaryRefs = Array.from({ length: 4 }, (_, i) =>
      makeReflection(hexId(`ref-fold-ordinary-${i}`), { content: `ordinary ${i}` }),
    );
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [restrictionObs, bigObs], "kept-entry"),
      reflectEntry("e2", [restrictionRef, ...ordinaryRefs], "kept-entry"),
    ];
    const reflectionsPoolMaxTokens = await lineTokens([
      restrictionRef,
      restrictionRef,
      ordinaryRefs[0]!,
    ]);
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens,
      fullFoldAlways: true,
    });
    expect(result.fullFold).toBe(true);
    const ids = result.reflections.map((r) => r.id);
    expect(ids).toContain(restrictionRef.id);
    expect(ids).not.toContain(ordinaryRefs[0]!.id);
    expect(result.priorityOverflow).toEqual([]);
  });

  it("preserves a marker-critical reflection whose support was superseded", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const staleObs = makeObservation(hexId("obs-marker-stale"), { relevance: "high" as const });
    const replacementObs = makeObservation(hexId("obs-marker-live"), {
      relevance: "medium" as const,
      supersedes: [staleObs.id],
    });
    const markedRef = makeReflection(hexId("ref-marker-restriction"), {
      content: "User decided: do not publish the test draft",
      relevance: "critical" as const,
      supportingObservationIds: [staleObs.id],
    });
    // Enough ordinary reflections to fill the pool: without the marker the
    // oldest reflection is the first casualty of the newest-first fill.
    const ordinaryRefs = Array.from({ length: 18 }, (_, i) =>
      makeReflection(hexId(`ref-marker-ordinary-${i}`), { content: `ordinary ${i}` }),
    );
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [staleObs], "kept-entry"),
      recordEntry("e2", [replacementObs], "kept-entry"),
      reflectEntry("e3", [markedRef, ...ordinaryRefs], "kept-entry"),
    ];
    const reflectionsPoolMaxTokens = await lineTokens([markedRef, markedRef, ordinaryRefs[0]!]);
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens,
      fullFoldAlways: true,
    });
    // Precondition: the superseded support left the projection; only the
    // marker keeps this restriction alive (#208 dropper interaction).
    expect(result.observations.map((o) => o.id)).not.toContain(staleObs.id);
    const ids = result.reflections.map((r) => r.id);
    expect(ids).toContain(markedRef.id);
    expect(ids).not.toContain(ordinaryRefs[0]!.id);
    expect(result.priorityOverflow).toEqual([]);
  });

  it("leaves the pool uncapped and overflow empty when reflectionsPoolMaxTokens is 0", async () => {
    const { buildCompactionProjection } = await import("../om/ledger/projection.js");
    const obs = makeObservation(hexId("obs-uncapped"), { relevance: "critical" as const });
    const refs = Array.from({ length: 6 }, (_, i) =>
      makeReflection(hexId(`ref-uncapped-${i}`), {
        content: `ordinary ${i}`,
        supportingObservationIds: [obs.id],
      }),
    );
    const entries: Entry[] = [
      src("kept-entry"),
      recordEntry("e1", [obs], "kept-entry"),
      reflectEntry("e2", refs, "kept-entry"),
    ];
    const result = buildCompactionProjection(entries, "kept-entry", {
      observationsPoolMaxTokens: 20_000,
      reflectionsPoolMaxTokens: 0,
      fullFoldAlways: true,
    });
    expect(result.reflections.map((r) => r.id)).toEqual(refs.map((r) => r.id));
    expect(result.priorityOverflow).toEqual([]);
  });
});
