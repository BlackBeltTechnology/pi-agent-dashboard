// Forked from pi-blackhole v0.5.20 tests/pool-consistency.test.ts (MIT, © 2026 k0valik).
/**
 * Observation-pool consistency harness for issue #120.
 *
 * The dropper trigger, the `/context memory` pool lines, and the footer P
 * gauge must all measure the same live active pool — plus, in manual mode,
 * the pending observation batches the trigger includes. These tests pin that
 * agreement so no surface can silently drift onto a different scope or token
 * basis, and they pin the manual-mode pending breakdown shown to users.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

// Pending state is persisted under the agent dir; redirect it to a temp dir.
const agentDir = mkdtempSync(join(tmpdir(), "pi-blackhole-pool-consistency-"));
vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();
  return { ...actual, getAgentDir: () => agentDir };
});

import { registerMemoryCommand } from "../commands/memory.js";
import { anyStageDue } from "../om/consolidation.js";
import { type Entry, foldLedger, observationPoolTokens } from "../om/ledger/index.js";
import {
  clearPendingState,
  type PendingOMState,
  readPendingState,
  savePendingObservation,
  savePendingUnanchored,
} from "../om/pending.js";
import { Runtime } from "../om/runtime.js";
import {
  branchSummary,
  observation,
  observationsDroppedEntry,
  observationsRecordedEntry,
  type TestEntry,
} from "./fixtures/session.js";

const SESSION = "pool-consistency-session";
const POOL_MAX = 2_800;

afterEach(() => {
  clearPendingState(SESSION);
});
afterAll(() => {
  rmSync(agentDir, { recursive: true, force: true });
});

function asEntries(entries: TestEntry[]): Entry[] {
  return entries as unknown as Entry[];
}

/** Branch with two live observations (700 + 700 = 1,400 tokens). */
function observationBranch(): TestEntry[] {
  return [
    branchSummary("raw-1", "x".repeat(400)),
    observationsRecordedEntry("om-obs-1", {
      observations: [
        observation("aaaaaaaaaaaa", { tokenCount: 700 }),
        observation("bbbbbbbbbbbb", { tokenCount: 700 }),
      ],
      coversUpToId: "raw-1",
    }),
  ];
}

function lastId(entries: Entry[]): string {
  const last = entries[entries.length - 1];
  if (!last) throw new Error("expected a non-empty entry list");
  return last.id;
}

function baseConfig(overrides: Record<string, unknown> = {}) {
  return {
    observeAfterTokens: 1_000_000,
    reflectAfterTokens: 1,
    compactAfterTokens: 81_000,
    observationsPoolMaxTokens: POOL_MAX,
    dropperPressureThreshold: 1,
    dropperPoolFullnessThreshold: 0.4,
    reflectorInputMaxTokens: 1_000_000,
    observerChunkMaxTokens: 40_000,
    observerPreambleMaxTokens: 0,
    passive: false,
    noAutoCompact: false,
    ...overrides,
  };
}

/** Real Runtime wired with the pool config; cursor keeps the reflector quiet. */
function triggerRuntime(overrides: Record<string, unknown> = {}): Runtime {
  const runtime = new Runtime();
  Object.assign(runtime.config, baseConfig(overrides));
  return runtime;
}

function memoryRuntime(config: Record<string, unknown>) {
  return {
    ensureConfig: vi.fn(),
    config,
    consolidationInFlight: false,
    compactInFlight: false,
    compactHookInFlight: false,
    lastObserverError: undefined,
    lastReflectorError: undefined,
    lastDropperError: undefined,
    staleCtxSkippedCompactions: 0,
  };
}

/** Run `/context memory` (status) and return the notified text. */
async function memoryStatus(entries: Entry[], config: Record<string, unknown>): Promise<string> {
  const handlers = new Map<string, (args: unknown, ctx: unknown) => Promise<void>>();
  const pi = {
    registerCommand: (
      name: string,
      def: { handler: (args: unknown, ctx: unknown) => Promise<void> },
    ) => {
      handlers.set(name, def.handler);
    },
  };
  const ui = { notify: vi.fn() };
  registerMemoryCommand(pi as never, memoryRuntime(config) as never);
  const handler = handlers.get("context memory");
  if (!handler) throw new Error("blackhole-memory handler not registered");

  await handler([], {
    cwd: "/tmp",
    sessionManager: { getBranch: () => entries, getSessionId: () => SESSION },
    ui,
  });

  const call = ui.notify.mock.calls[0];
  if (!call) throw new Error("blackhole-memory did not notify");
  return String(call[0]);
}

describe("observationPoolTokens", () => {
  it("sums and counts the active observations", () => {
    expect(observationPoolTokens(asEntries(observationBranch()))).toEqual({
      tokens: 1_400,
      count: 2,
    });
  });

  it("excludes tombstoned observations from the sum and count", () => {
    const entries = [
      ...observationBranch(),
      observationsDroppedEntry("om-drop-1", {
        observationIds: ["bbbbbbbbbbbb"],
        coversUpToId: "om-obs-1",
      }),
    ];
    expect(observationPoolTokens(asEntries(entries))).toEqual({ tokens: 700, count: 1 });
  });

  it("does not restore a ledger-tombstoned observation from pending batches", () => {
    const entries = [
      ...observationBranch(),
      observationsDroppedEntry("om-drop-1", {
        observationIds: ["bbbbbbbbbbbb"],
        coversUpToId: "om-obs-1",
      }),
    ];
    savePendingObservation(SESSION, {
      coversUpToId: "raw-1",
      data: { observations: [observation("bbbbbbbbbbbb", { tokenCount: 700 })] },
    });

    expect(observationPoolTokens(asEntries(entries), readPendingState(SESSION))).toEqual({
      tokens: 700,
      count: 1,
    });
  });

  it("adds every pending observation batch when pending is supplied", () => {
    const pending: PendingOMState = {
      observationBatches: [
        {
          coversUpToId: "raw-1",
          data: {
            observations: [observation("cccccccccccc", { tokenCount: 300 })],
          },
        },
        {
          coversUpToId: "raw-1",
          data: {
            observations: [observation("dddddddddddd", { tokenCount: 200 })],
          },
        },
      ],
    };
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 1_900,
      count: 4,
    });
  });

  it("adds pending unanchored batches to the pool", () => {
    const pending: PendingOMState = {
      unanchoredBatches: [
        {
          data: {
            observations: [observation("cccccccccccc", { tokenCount: 300 })],
          },
        },
      ],
    };
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 1_700,
      count: 3,
    });
  });

  it("counts a pending unanchored duplicate of a branch observation only once", () => {
    const pending: PendingOMState = {
      unanchoredBatches: [
        {
          data: {
            observations: [observation("aaaaaaaaaaaa", { tokenCount: 700 })],
          },
        },
      ],
    };
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 1_400,
      count: 2,
    });
  });

  it("counts an observation recorded in both the branch and pending only once", () => {
    const pending: PendingOMState = {
      observationBatches: [
        {
          coversUpToId: "raw-1",
          data: { observations: [observation("aaaaaaaaaaaa", { tokenCount: 700 })] },
        },
      ],
    };
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 1_400,
      count: 2,
    });
  });

  it("applies pending drop batches to pending observations", () => {
    const pending: PendingOMState = {
      observationBatches: [
        {
          coversUpToId: "raw-1",
          data: { observations: [observation("cccccccccccc", { tokenCount: 300 })] },
        },
      ],
      droppedBatches: [
        {
          coversUpToId: "raw-1",
          data: { coversUpToId: "raw-1", observationIds: ["cccccccccccc"] },
        },
      ],
    };
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 1_400,
      count: 2,
    });
  });

  it("falls back to the singular pending drop when no drop batches exist", () => {
    const pending: PendingOMState = {
      dropped: {
        coversUpToId: "om-obs-1",
        data: { coversUpToId: "om-obs-1", observationIds: ["bbbbbbbbbbbb"] },
      },
    };
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 700,
      count: 1,
    });
  });

  it("skips pending observations without a usable id/content/tokenCount", () => {
    const pending: PendingOMState = {
      observationBatches: [
        {
          coversUpToId: "raw-1",
          data: { observations: [{ id: "cccccccccccc", content: "no token count here" }] },
        },
      ],
    };
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 1_400,
      count: 2,
    });
  });

  it("measures only the branch when pending is omitted", () => {
    const entries = asEntries([branchSummary("raw-1", "x".repeat(400))]);
    expect(observationPoolTokens(entries)).toEqual({ tokens: 0, count: 0 });
  });

  it("round-trips unanchored batches through the pending file", () => {
    savePendingUnanchored(SESSION, {
      data: { observations: [observation("cccccccccccc", { tokenCount: 300 })] },
    });

    const pending = readPendingState(SESSION);
    expect(pending.unanchoredBatches).toHaveLength(1);
    expect(pending.unanchoredBatches?.[0].data).toEqual({
      observations: [observation("cccccccccccc", { tokenCount: 300 })],
    });
    // The kept fact joins the pool while the branch stays untouched.
    expect(observationPoolTokens(asEntries(observationBranch()), pending)).toEqual({
      tokens: 1_700,
      count: 3,
    });
  });

  it("sanitizes unanchored batches without a payload on read", () => {
    const dir = join(agentDir, "pi-blackhole");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${SESSION}-pending.json`),
      JSON.stringify({
        // { data: undefined } serializes to {} and is dropped. Unlike recorded
        // batches (payload-presence rule), unanchored batches must carry a
        // valid observation payload: the preamble/reflector/dropper consumers
        // flatMap observations without per-item checks, so shape validation
        // happens here, once, at the read gate.
        unanchoredBatches: [{ data: undefined }, { data: { observations: [] } }],
      }),
    );

    expect(readPendingState(SESSION).unanchoredBatches).toEqual([]);
  });

  it("drops malformed unanchored batches but keeps valid ones on read", () => {
    const dir = join(agentDir, "pi-blackhole");
    mkdirSync(dir, { recursive: true });
    const valid = { observations: [observation("cccccccccccc", { tokenCount: 300 })] };
    writeFileSync(
      join(dir, `${SESSION}-pending.json`),
      JSON.stringify({
        unanchoredBatches: [
          // Non-array observations would flow into flatMap consumers as an
          // element instead of defaulting to [].
          { data: { observations: "not-an-array" } },
          // Missing id/relevance/tokenCount would poison token budgets.
          { data: { observations: [{ content: "no identity" }] } },
          { data: valid },
        ],
      }),
    );

    expect(readPendingState(SESSION).unanchoredBatches).toEqual([{ data: valid }]);
  });

  it("matches the inline fold sum on a pre-compaction branch (no snapshot)", () => {
    const entries = asEntries(observationBranch());
    const inline = foldLedger(entries).activeObservations.reduce(
      (sum, current) => sum + current.tokenCount,
      0,
    );
    expect(observationPoolTokens(entries).tokens).toBe(inline);
  });
});

describe("dropper pool pressure", () => {
  function pressureRuntime(pressure: number, poolMax = POOL_MAX): Runtime {
    return triggerRuntime({
      reflectAfterTokens: 1_000_000,
      reflectorInputMaxTokens: 1_000_000,
      observationsPoolMaxTokens: poolMax,
      dropperPressureThreshold: pressure,
    });
  }

  it("uses observationsPoolMaxTokens as the pressure basis", () => {
    const entries = asEntries(observationBranch()); // 1,400 / 2,800 tokens
    const runtime = pressureRuntime(0.49); // threshold 1,372
    runtime.advanceCursor("dropper", lastId(entries), "skipped");
    expect(anyStageDue(entries, runtime, undefined)).toBe(true);
  });

  it("stays idle below the pressure threshold", () => {
    const entries = asEntries(observationBranch());
    const runtime = pressureRuntime(0.51); // threshold 1,428
    runtime.advanceCursor("dropper", lastId(entries), "skipped");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });

  it("treats a threshold of 1 as pressure disabled", () => {
    const entries = asEntries(observationBranch());
    const runtime = pressureRuntime(1, 1_400);
    runtime.advanceCursor("dropper", lastId(entries), "skipped");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });
});

describe("trigger / display pool agreement", () => {
  it("auto mode: the trigger gate and the memory pool line share the live pool fraction", async () => {
    const entries = asEntries(observationBranch());
    const tip = lastId(entries);
    // Pool is 1,400 / 2,800 = 50%.
    expect(observationPoolTokens(entries).tokens).toBe(1_400);

    const below = triggerRuntime({ dropperPoolFullnessThreshold: 0.49 });
    below.advanceCursor("reflector", tip, "skipped");
    expect(anyStageDue(entries, below, undefined)).toBe(true);

    const above = triggerRuntime({ dropperPoolFullnessThreshold: 0.51 });
    above.advanceCursor("reflector", tip, "skipped");
    expect(anyStageDue(entries, above, undefined)).toBe(false);

    const message = await memoryStatus(entries, baseConfig());
    expect(message).toContain("~1,400 / 2,800 tokens (50%)");
    // Auto mode has no pending state, so no pending breakdown is printed.
    expect(message).not.toContain("pending 1,400");
  });

  it("manual mode: the trigger and the memory pool line both include pending batches", async () => {
    const entries = asEntries([branchSummary("raw-1", "x".repeat(400))]);
    savePendingObservation(SESSION, {
      coversUpToId: "raw-1",
      data: {
        observations: [
          observation("aaaaaaaaaaaa", { tokenCount: 700 }),
          observation("bbbbbbbbbbbb", { tokenCount: 700 }),
        ],
      },
    });
    const pending = readPendingState(SESSION);
    // Branch pool is empty; the whole 1,400-token pool lives in pending.
    expect(observationPoolTokens(entries).tokens).toBe(0);
    expect(observationPoolTokens(entries, pending).tokens).toBe(1_400);

    const config = baseConfig({ compaction: "manual", dropperPoolFullnessThreshold: 0.49 });
    const runtime = triggerRuntime(config);
    runtime.advanceCursor("reflector", "raw-1", "skipped");
    expect(anyStageDue(entries, runtime, pending)).toBe(true);

    const message = await memoryStatus(entries, config);
    expect(message).toContain("~1,400 / 2,800 tokens (50%)");
    expect(message).toContain("· branch 0 + pending 1,400");
  });
});
