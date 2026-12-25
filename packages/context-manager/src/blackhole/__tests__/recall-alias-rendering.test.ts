// Forked from pi-blackhole v0.6.0 tests/recall-alias-rendering.test.ts (MIT, © 2026 k0valik).
/**
 * Sticky memory aliases, exact source anchors, and alias-aware summary rendering.
 *
 * These tests cover Plan 1 of the recall-surface work. The legacy hex-only
 * output remains the default when no render context is supplied.
 */
import { describe, expect, it } from "vitest";
import {
  formatAnchorIndices,
  formatSourceAnchors,
  type SourceAnchorContext,
  visibleSourceIndices,
} from "../core/source-anchors.js";
import { assignAliasesForSelection, buildAliasMap } from "../om/ledger/aliases.js";
import { buildCompactionProjection } from "../om/ledger/projection.js";
import {
  type MemoryRenderContext,
  makeReflectionRenderer,
  observationToSummaryLine,
  renderSummary,
  selectPriorObservations,
} from "../om/ledger/render-summary.js";
import type { Entry, MemoryDetails, Observation, Reflection } from "../om/ledger/types.js";

function makeObservation(id: string, overrides: Partial<Observation> = {}): Observation {
  return {
    id,
    content: `observation ${id}`,
    timestamp: "2026-01-01 12:00",
    relevance: "medium",
    sourceEntryIds: ["entry-a"],
    tokenCount: 10,
    ...overrides,
  };
}

function makeReflection(id: string, overrides: Partial<Reflection> = {}): Reflection {
  return {
    id,
    content: `reflection ${id}`,
    supportingObservationIds: ["obs-a"],
    tokenCount: 10,
    ...overrides,
  };
}

function details(
  reflections: Reflection[],
  observations: Observation[],
  fullFold = false,
): MemoryDetails {
  return { type: "om.folded", version: 1, fullFold, reflections, observations };
}

function compaction(id: string, memory: MemoryDetails, nested = false): Entry {
  return {
    type: "compaction",
    id,
    details: nested ? { "om.folded": memory } : memory,
  };
}

function anchorContext(entries: Record<string, number>, lineage: string[]): SourceAnchorContext {
  return {
    indexByEntryId: new Map(Object.entries(entries)),
    lineageEntryIds: new Set(lineage),
  };
}

describe("buildAliasMap", () => {
  it("assigns aliases in render order and keeps first assignment across compactions", () => {
    const refA = makeReflection("aaaaaaaaaaaa");
    const refB = makeReflection("bbbbbbbbbbbb");
    const obsA = makeObservation("cccccccccccc");
    const obsB = makeObservation("dddddddddddd");
    const first = compaction("c1", details([refA], [obsA, obsB]));
    const second = compaction("c2", details([refB, refA], [obsB, obsA]));
    const map = buildAliasMap([first, second]);

    expect(map.byId.get(refA.id)).toBe("m1");
    expect(map.byId.get(obsA.id)).toBe("m2");
    expect(map.byId.get(obsB.id)).toBe("m3");
    expect(map.byId.get(refB.id)).toBe("m4");
    expect(map.nextNumber).toBe(5);
  });

  it("supports nested om.folded details and ignores legacy compactions without details", () => {
    const ref = makeReflection("aaaaaaaaaaaa");
    const obs = makeObservation("bbbbbbbbbbbb");
    const nested = compaction("c1", details([ref], [obs]), true);
    const legacy = { type: "compaction", id: "c0" } as Entry;
    const map = buildAliasMap([legacy, nested]);

    expect(map.byId.get(ref.id)).toBe("m1");
    expect(map.byId.get(obs.id)).toBe("m2");
  });

  it("does not derive aliases for records that only appear in another branch", () => {
    const onlyFirst = compaction("c1", details([makeReflection("aaaaaaaaaaaa")], []));
    const second = compaction("c2", details([makeReflection("bbbbbbbbbbbb")], []));
    const map = buildAliasMap([second]);
    expect(map.byId.has("aaaaaaaaaaaa")).toBe(false);
    expect(map.byId.get("bbbbbbbbbbbb")).toBe("m1");
    expect(buildAliasMap([onlyFirst]).byId.get("aaaaaaaaaaaa")).toBe("m1");
  });

  it("ignores invalid details and is deterministic on repeated calls", () => {
    const valid = makeObservation("aaaaaaaaaaaa");
    const map = buildAliasMap([
      { type: "compaction", id: "bad", details: { type: "om.folded", version: 99 } } as Entry,
      { type: "compaction", id: "bad2", details: null } as Entry,
      compaction("c1", details([], [valid])),
    ]);

    expect(map.byId.get(valid.id)).toBe("m1");
    expect(
      buildAliasMap([
        { type: "compaction", id: "bad", details: { type: "om.folded", version: 99 } } as Entry,
        { type: "compaction", id: "bad2", details: null } as Entry,
        compaction("c1", details([], [valid])),
      ]).byId,
    ).toEqual(map.byId);
  });
});

describe("assignAliasesForSelection", () => {
  it("preserves existing aliases and assigns next numbers in render order", () => {
    const prior = {
      byId: new Map([
        ["aaaaaaaaaaaa", "m1"],
        ["bbbbbbbbbbbb", "m3"],
      ]),
      nextNumber: 4,
    };
    const next = assignAliasesForSelection(
      prior,
      [makeReflection("cccccccccccc")],
      [makeObservation("dddddddddddd"), makeObservation("eeeeeeeeeeee")],
    );

    expect(next.byId.get("aaaaaaaaaaaa")).toBe("m1");
    expect(next.byId.get("bbbbbbbbbbbb")).toBe("m3");
    expect(next.byId.get("cccccccccccc")).toBe("m4");
    expect(next.byId.get("dddddddddddd")).toBe("m5");
    expect(next.byId.get("eeeeeeeeeeee")).toBe("m6");
    expect(next.nextNumber).toBe(7);
  });

  it("does not assign aliases to records that are not selected", () => {
    const prior = { byId: new Map<string, string>(), nextNumber: 1 };
    const next = assignAliasesForSelection(prior, [], [makeObservation("aaaaaaaaaaaa")]);

    expect(next.byId.has("bbbbbbbbbbbb")).toBe(false);
    expect(next.byId.size).toBe(1);
  });
});

describe("source anchors", () => {
  const ctx = anchorContext(
    {
      "entry-30": 30,
      "entry-420": 420,
      "entry-421": 421,
      "entry-422": 422,
      "entry-531": 531,
    },
    ["entry-30", "entry-420", "entry-421", "entry-422", "entry-531"],
  );

  it("formats a single index and consecutive runs", () => {
    expect(formatAnchorIndices([134])).toBe("#134");
    expect(formatAnchorIndices([420, 421, 422])).toBe("#420-422");
  });

  it("formats disjoint exact sources without a bounding span", () => {
    expect(formatAnchorIndices([30, 420, 421, 422, 531])).toBe("#30,#420-422,#531");
  });

  it("deduplicates, sorts, and filters off-lineage sources", () => {
    const indices = visibleSourceIndices(
      ["entry-531", "entry-420", "off-lineage", "entry-420", "entry-30"],
      ctx,
    );
    expect(indices).toEqual([30, 420, 531]);
    expect(formatSourceAnchors(["entry-531", "off-lineage", "entry-30"], ctx)).toBe("#30,#531");
  });

  it("does not cap the number of coalesced runs", () => {
    const indices = Array.from({ length: 200 }, (_, i) => i * 2);
    const formatted = formatAnchorIndices(indices);
    expect(formatted.split("#").length - 1).toBe(200);
    expect(formatted).toContain("#398");
  });

  it("returns undefined when no source is lineage-visible", () => {
    expect(formatSourceAnchors(["off-lineage"], ctx)).toBeUndefined();
  });
});

describe("alias-aware rendering", () => {
  const observation = makeObservation("aaaaaaaaaaaa", {
    sourceEntryIds: ["entry-30", "entry-420", "entry-421", "entry-422", "entry-531"],
  });
  const anchor = anchorContext(
    {
      "entry-20": 20,
      "entry-30": 30,
      "entry-420": 420,
      "entry-421": 421,
      "entry-422": 422,
      "entry-531": 531,
    },
    ["entry-20", "entry-30", "entry-420", "entry-421", "entry-422", "entry-531"],
  );
  const context: MemoryRenderContext = {
    ...anchor,
    aliasById: new Map([[observation.id, "m12"]]),
    observationById: new Map([[observation.id, observation]]),
  };

  it("renders an observation with its alias and exact sources", () => {
    expect(observationToSummaryLine(observation, context)).toMatch(/^\[m12 @ #30,#420-422,#531\] /);
  });

  it("renders alias-only when no source is visible", () => {
    const isolated = makeObservation("bbbbbbbbbbbb", { sourceEntryIds: ["off-lineage"] });
    const isolatedContext: MemoryRenderContext = {
      ...context,
      aliasById: new Map([[isolated.id, "m2"]]),
      observationById: new Map([[isolated.id, isolated]]),
    };
    expect(observationToSummaryLine(isolated, isolatedContext)).toMatch(/^\[m2\] /);
  });

  it("keeps the legacy hex line when no context is supplied", () => {
    expect(observationToSummaryLine(observation)).toMatch(/^\[aaaaaaaaaaaa\] /);
  });

  it("anchors a reflection to its newest supporting observation by visible source", () => {
    const older = makeObservation("bbbbbbbbbbbb", { sourceEntryIds: ["entry-30"] });
    const newer = makeObservation("cccccccccccc", { sourceEntryIds: ["entry-531"] });
    const reflection = makeReflection("dddddddddddd", {
      supportingObservationIds: [newer.id, older.id],
    });
    const reflectionContext: MemoryRenderContext = {
      ...anchor,
      aliasById: new Map([[reflection.id, "m7"]]),
      observationById: new Map([
        [older.id, older],
        [newer.id, newer],
      ]),
    };

    const line = makeReflectionRenderer(
      { timestamps: false, supersedes: false },
      reflectionContext,
    )(reflection);
    expect(line).toMatch(/^\[m7 @ #531\] /);
  });

  it("uses a later supporting observation when max visible sources tie", () => {
    const first = makeObservation("bbbbbbbbbbbb", { sourceEntryIds: ["entry-30"] });
    const later = makeObservation("cccccccccccc", {
      sourceEntryIds: ["entry-30", "entry-531"],
    });
    const reflection = makeReflection("dddddddddddd", {
      supportingObservationIds: [first.id, later.id],
    });
    const reflectionContext: MemoryRenderContext = {
      ...anchor,
      aliasById: new Map([[reflection.id, "m7"]]),
      observationById: new Map([
        [first.id, first],
        [later.id, later],
      ]),
    };

    const line = makeReflectionRenderer(
      { timestamps: false, supersedes: false },
      reflectionContext,
    )(reflection);
    expect(line).toMatch(/^\[m7 @ #30,#531\] /);
  });

  it("uses the later ledger record when max visible sources tie", () => {
    const first = makeObservation("bbbbbbbbbbbb", { sourceEntryIds: ["entry-30"] });
    const later = makeObservation("cccccccccccc", {
      sourceEntryIds: ["entry-20", "entry-30"],
    });
    const reflection = makeReflection("dddddddddddd", {
      supportingObservationIds: [first.id, later.id],
    });
    const reflectionContext: MemoryRenderContext = {
      ...anchor,
      aliasById: new Map([[reflection.id, "m7"]]),
      observationById: new Map([
        [first.id, first],
        [later.id, later],
      ]),
    };

    const line = makeReflectionRenderer(
      { timestamps: false, supersedes: false },
      reflectionContext,
    )(reflection);
    expect(line).toMatch(/^\[m7 @ #20,#30\] /);
  });

  it("renders alias-only when no supporting observation has a visible source", () => {
    const support = makeObservation("bbbbbbbbbbbb", { sourceEntryIds: ["off-lineage"] });
    const reflection = makeReflection("dddddddddddd", {
      supportingObservationIds: [support.id],
    });
    const reflectionContext: MemoryRenderContext = {
      ...anchor,
      aliasById: new Map([[reflection.id, "m7"]]),
      observationById: new Map([[support.id, support]]),
    };

    const line = makeReflectionRenderer(
      { timestamps: false, supersedes: false },
      reflectionContext,
    )(reflection);
    expect(line).toMatch(/^\[m7\] /);
  });

  it("renders a full summary with aliases for reflections and observations", () => {
    const reflection = makeReflection("dddddddddddd", {
      supportingObservationIds: [observation.id],
    });
    const result = renderSummary(
      [reflection],
      [observation],
      { timestamps: false, supersedes: false },
      {
        ...context,
        aliasById: new Map([
          [reflection.id, "m1"],
          [observation.id, "m2"],
        ]),
        observationById: new Map([[observation.id, observation]]),
      },
    );

    expect(result).toContain("[m1 @ #30,#420-422,#531]");
    expect(result).toContain("[m2 @ #30,#420-422,#531]");
    expect(result).not.toContain("[aaaaaaaaaaaa]");
  });

  it("uses the raw id for an unaliased supersedes target during placeholder budgeting", () => {
    const reflection = makeReflection("dddddddddddd", {
      content: "tests pass",
      supersedes: ["aaaaaaaaaaaa"],
    });
    const reflectionContext: MemoryRenderContext = {
      ...anchor,
      aliasById: new Map([[reflection.id, "m1"]]),
      observationById: new Map(),
      aliasPlaceholder: "m00000",
    };
    const line = makeReflectionRenderer(
      { timestamps: false, supersedes: true },
      reflectionContext,
    )(reflection);
    expect(line).toBe("[m1] tests pass (supersedes aaaaaaaaaaaa)");
  });

  it("caches observation ledger order across repeated reflection renders", () => {
    class CountingMap extends Map<string, Observation> {
      keysCalls = 0;
      override keys(): MapIterator<string> {
        this.keysCalls++;
        return super.keys();
      }
    }
    const first = makeObservation("bbbbbbbbbbbb", { sourceEntryIds: ["entry-30"] });
    const later = makeObservation("cccccccccccc", { sourceEntryIds: ["entry-20", "entry-30"] });
    const observations = new CountingMap([
      [first.id, first],
      [later.id, later],
    ]);
    const reflection = makeReflection("dddddddddddd", {
      supportingObservationIds: [first.id, later.id],
    });
    const reflectionContext: MemoryRenderContext = {
      ...anchor,
      aliasById: new Map([[reflection.id, "m7"]]),
      observationById: observations,
    };
    const render = makeReflectionRenderer(
      { timestamps: false, supersedes: false },
      reflectionContext,
    );
    render(reflection);
    render(reflection);
    expect(observations.keysCalls).toBe(1);
  });
});

describe("alias-aware pool budgeting", () => {
  it("uses the supplied observation renderer for the token budget", () => {
    const first = makeObservation("aaaaaaaaaaaa", { relevance: "high" });
    const second = makeObservation("bbbbbbbbbbbb", { relevance: "high" });
    const selected = selectPriorObservations(
      [first, second],
      80,
      (observation) => `[${observation.id}] ${"x".repeat(400)}`,
    );

    expect(selected).toEqual([]);
  });
});

describe("alias-aware projection budgeting", () => {
  it("uses the supplied observation renderer for pool selection", () => {
    const observation = makeObservation("aaaaaaaaaaaa", { relevance: "high" });
    const entries: Entry[] = [
      {
        id: "om",
        type: "custom",
        customType: "om.observations.recorded",
        data: { observations: [observation], coversUpToId: "m0" },
      },
      {
        id: "m0",
        type: "message",
        message: { role: "user", content: "source" },
      },
    ];
    const result = buildCompactionProjection(entries, "m0", {
      observationsPoolMaxTokens: 20,
      renderObservation: () => "x".repeat(200),
    });
    expect(result.observations).toEqual([]);
  });
});
