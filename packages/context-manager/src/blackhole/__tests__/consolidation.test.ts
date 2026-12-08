// Forked from pi-blackhole v0.5.20 tests/consolidation.test.ts (MIT, © 2026 k0valik).
// @ts-nocheck -- ported upstream test; pi 1.8 / vitest 4 typings are stricter than upstream's pinned pi 1.6.1 (see FORK.md "Test port")

import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  anyStageDue,
  type ConsolidationCtx,
  capSourceEntriesToTokens,
  makeModelResolver,
  runConsolidationPipeline,
} from "../om/consolidation.js";
import {
  clearPendingState,
  readPendingState,
  savePendingDropped,
  savePendingObservation,
} from "../om/pending.js";
import { WorkerStreamError } from "../om/retryable-error.js";
import { Runtime } from "../om/runtime.js";
import { createExtensionApiDouble } from "./fixtures/pi-extension-api.js";
import {
  branchSummary,
  compactionEntry,
  customMessage,
  observation,
  observationsDroppedEntry,
  observationsRecordedEntry,
  rawMessage,
  reflection,
  reflectionsRecordedEntry,
  type TestEntry,
  textCustomMessage,
} from "./fixtures/session.js";

/** Cursor round trips write real pending files, so redirect the agent dir. */
const cursorTestDir = join(tmpdir(), `pi-blackhole-consolidation-cursors-${Date.now()}`);
const cooldownFile = join(cursorTestDir, "pi-blackhole", "pi-blackhole-cooldown.json");
vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@earendil-works/pi-coding-agent")>();
  return { ...actual, getAgentDir: () => cursorTestDir };
});

interface ObserverAgentInput {
  chunk: string;
  allowedSourceEntryIds: string[];
  priorObservations: string[];
  priorReflections: string[];
  model?: { provider?: string; id?: string };
  signal?: AbortSignal;
}

interface DropperAgentInput {
  reflections: import("../om/ledger/types.js").Reflection[];
  renderReflection?: (r: import("../om/ledger/types.js").Reflection) => string;
  model: { provider: string; id: string };
  observations: Array<{ id: string }>;
  budgetTokens: number;
  signal?: AbortSignal;
}

const agents = vi.hoisted(() => ({
  runObserver: vi.fn<(input: ObserverAgentInput) => Promise<unknown>>(),
  runReflector: vi.fn(),
  runDropper: vi.fn<(input: DropperAgentInput) => Promise<string[] | undefined>>(),
}));
vi.mock("../om/agents/observer/agent.js", () => ({ runObserver: agents.runObserver }));
vi.mock("../om/agents/reflector/agent.js", () => ({ runReflector: agents.runReflector }));
vi.mock("../om/agents/dropper/agent.js", () => ({ runDropper: agents.runDropper }));

function mockCtx(notifyCalls: Array<{ message: string; level?: string }>): ConsolidationCtx {
  return {
    cwd: "/tmp",
    hasUI: true,
    ui: {
      notify: (message: string, type?: "warning" | "info" | "error") => {
        notifyCalls.push({ message, level: type });
      },
    },
    model: undefined,
    modelRegistry: {
      find: () => undefined,
      getApiKeyAndHeaders: async () => ({ ok: false }),
    },
    sessionManager: {
      getBranch: () => [],
      getSessionId: () => "test-session",
    },
  };
}

describe("makeModelResolver — per-stage failure notifications", () => {
  test("each stage shows its own failure notification when no models are available", async () => {
    const runtime = new Runtime("/tmp");
    runtime.config.memory = true;
    // No observer/reflector/dropper models configured → all fail
    runtime.config.observerModel = undefined;
    runtime.config.reflectorModel = undefined;
    runtime.config.dropperModel = undefined;
    runtime.config.observerFallbackModels = [];
    runtime.config.reflectorFallbackModels = [];
    runtime.config.dropperFallbackModels = [];

    const notifyCalls: Array<{ message: string; level?: string }> = [];
    const ctx = mockCtx(notifyCalls);
    const generation = runtime.captureGeneration("test-session");
    const resolver = makeModelResolver(runtime, ctx, generation);

    // Observer stage fails → should show notification
    runtime.consolidationPhase = "observer";
    runtime.resolveFailureNotified = false;
    const observerResult = await resolver("observer");
    expect(observerResult).toBeUndefined();
    expect(notifyCalls.length).toBe(1);
    expect(notifyCalls[0]!.message).toContain("observer skipped");

    // Pipeline resets the flag at each stage boundary
    runtime.resolveFailureNotified = false;

    // Reflector stage ALSO fails → should show its own notification
    runtime.consolidationPhase = "reflector";
    const reflectorResult = await resolver("reflector");
    expect(reflectorResult).toBeUndefined();
    expect(notifyCalls.length).toBe(2);
    expect(notifyCalls[1]!.message).toContain("reflector skipped");
  });
});

describe("anyStageDue with cursors", () => {
  test("observer NOT due when cursor has advanced past all entries", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    // Fake config - observe threshold is 100 tokens
    runtime.config.observeAfterTokens = 100;
    runtime.config.reflectAfterTokens = 100000; // keep reflector/dropper from being due
    runtime.config.observationsPoolMaxTokens = 1000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;
    // Cursor has advanced past all entries → observer should NOT be due
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [
            {
              type: "text",
              text: "hello world this is a long message that should be over 100 tokens worth of characters",
            },
          ],
        },
      },
    ];
    runtime.advanceCursor("observer", "msg-1", "empty");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });

  test("observer NOT due when no cursor and tokens below threshold (no observation markers)", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100;
    runtime.config.reflectAfterTokens = 100000;
    runtime.config.observationsPoolMaxTokens = 1000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;
    // No cursor, tokens over threshold → observer should be due
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [
            {
              type: "text",
              text: "hello world this is a long message that should be over 100 tokens worth of characters and more stuff to make it longer and longer and longer",
            },
          ],
        },
      },
    ];
    expect(anyStageDue(entries, runtime, undefined)).toBe(false); // no observer markers → raw tokens counted from scratch
  });

  test("dropper NOT due when cursor advanced and no new data, no pressure", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 5;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;
    // Cursor advanced past all entries, pool < 10%, no new data → dropper NOT due
    const entries = [
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          observations: [{ id: "o1", content: "a".repeat(100), tokenCount: 25 }],
        },
      },
    ];
    runtime.advanceCursor("dropper", "obs-1", "skipped");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });

  test("dropper due when pool fullness passes a lowered fullness threshold", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 5;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPoolFullnessThreshold = 0.01; // 1%
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 10_000; // pressure needs 7,000 — pool only has 1,400
    // No dropper cursor → token condition is rawTokensSinceDropCoverage ≥ 5 (msg-1 ≈ 50 tokens).
    // Pool: 2 obs × 700 = 1,400 / 100,000 = 1.4% ≥ 1% → dropper due.
    // Reflector is silenced by advancing its cursor past all entries.
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "a".repeat(200) }],
        },
      },
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "msg-1",
          observations: [
            {
              id: "aaaaaaaaaaaa",
              content: "x".repeat(100),
              timestamp: "2026-08-01T00:00:00.000Z",
              relevance: "low",
              sourceEntryIds: ["msg-1"],
              tokenCount: 700,
            },
            {
              id: "bbbbbbbbbbbb",
              content: "y".repeat(100),
              timestamp: "2026-08-01T00:00:00.001Z",
              relevance: "medium",
              sourceEntryIds: ["msg-1"],
              tokenCount: 700,
            },
          ],
        },
      },
    ];
    runtime.advanceCursor("reflector", "obs-1", "skipped");
    expect(anyStageDue(entries, runtime, undefined)).toBe(true);
  });

  test("dropper NOT due when pool fullness is below the configured threshold", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 5;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPoolFullnessThreshold = 0.05; // 5% — pool at 1.4%
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 10_000; // pressure needs 7,000 — pool only has 1,400
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "a".repeat(200) }],
        },
      },
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "msg-1",
          observations: [
            {
              id: "aaaaaaaaaaaa",
              content: "x".repeat(100),
              timestamp: "2026-08-01T00:00:00.000Z",
              relevance: "low",
              sourceEntryIds: ["msg-1"],
              tokenCount: 700,
            },
            {
              id: "bbbbbbbbbbbb",
              content: "y".repeat(100),
              timestamp: "2026-08-01T00:00:00.001Z",
              relevance: "medium",
              sourceEntryIds: ["msg-1"],
              tokenCount: 700,
            },
          ],
        },
      },
    ];
    runtime.advanceCursor("reflector", "obs-1", "skipped");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });

  test("reflector due when new observation batches exist AND token threshold met", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 10;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;
    // Cursor at msg-1, enough tokens after cursor (msg-2 has 200 chars ~50 tokens) + new obs batch → reflector due
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "cursor here" }],
        },
      },
      {
        type: "message",
        id: "msg-2",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
      {
        type: "custom",
        id: "obs-2",
        customType: "om.observations.recorded",
        data: { observations: [] },
      },
    ];
    runtime.advanceCursor("reflector", "msg-1", "recorded");
    expect(anyStageDue(entries, runtime, undefined)).toBe(true);
  });

  test("reflector NOT due when new obs batch exists but token threshold NOT met", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 500; // need 500 tokens
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;
    // Cursor at msg-1, only 50 chars (~12 tokens) after cursor (msg-2) → below 500 threshold
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "cursor here" }],
        },
      },
      {
        type: "message",
        id: "msg-2",
        message: { role: "user", content: [{ type: "text", text: "tiny" }] },
      },
      {
        type: "custom",
        id: "obs-2",
        customType: "om.observations.recorded",
        data: { observations: [] },
      },
    ];
    runtime.advanceCursor("reflector", "msg-1", "recorded");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });
});

describe("anyStageDue with pending state (manual mode)", () => {
  test("reflector due when pending observation batch exists after cursor", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 10;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
      {
        type: "message",
        id: "msg-2",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
    ];
    runtime.advanceCursor("reflector", "msg-1", "recorded");
    const pending: any = {
      observationBatches: [{ coversUpToId: "msg-2", data: { observations: [] } }],
    };
    expect(anyStageDue(entries, runtime, pending)).toBe(true);
  });

  test("dropper due when pending pool exceeds threshold (manual mode)", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 100000;
    runtime.config.observationsPoolMaxTokens = 1000;
    runtime.config.dropperPressureThreshold = 0.99;
    runtime.config.reflectorInputMaxTokens = 1000;
    // Branch has conversation entries (normal manual mode), no OM markers.
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
    ];
    const pending: any = {
      observationBatches: [
        {
          coversUpToId: "msg-1",
          data: {
            observations: [{ id: "o1", content: "x".repeat(500), tokenCount: 125 }],
          },
        },
      ],
    };
    // No cursors → rawTokensSinceDropCoverage on entries with conversation
    // → some tokens > 0.  Pool from pending: 125/1000 = 12.5% > 10%.
    // Both gates pass → dropper due.
    expect(anyStageDue(entries, runtime, pending)).toBe(true);
  });

  test("pipeline launches when observer not due but pending has new data for reflector", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 5;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.99;
    runtime.config.reflectorInputMaxTokens = 500;
    // Observer cursor advanced past all entries → not due
    // Reflector cursor is behind (at msg-1), new batch at msg-2
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: { role: "user", content: [{ type: "text", text: "old" }] },
      },
      {
        type: "message",
        id: "msg-2",
        message: {
          role: "user",
          content: [{ type: "text", text: "new message after reflector cursor" }],
        },
      },
    ];
    runtime.advanceCursor("observer", "msg-2", "recorded"); // advanced past all
    runtime.advanceCursor("reflector", "msg-1", "recorded"); // still at msg-1
    // Pending has a NEW batch (coversUpToId after the reflector cursor)
    const pending: any = {
      observationBatches: [
        { coversUpToId: "msg-1", data: { observations: [] } }, // old, cursor is here
        {
          coversUpToId: "msg-2",
          data: {
            observations: [{ id: "o2", content: "fresh", tokenCount: 10 }],
          },
        }, // new!
      ],
    };
    // Reflector should see the new batch at msg-2 (after cursor at msg-1)
    expect(anyStageDue(entries, runtime, pending)).toBe(true);
  });

  test("reflector due when cursor state 'initial' and pending batch exists after cursor", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 10;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;

    // Branch entries - cursor fell back to msg-1 coverage marker (state "initial")
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
      {
        type: "message",
        id: "msg-2",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
    ];
    runtime.advanceCursor("reflector", "msg-1", "initial");

    // Pending has a new batch at msg-2 (after cursor at msg-1)
    const pending: any = {
      observationBatches: [
        {
          coversUpToId: "msg-2",
          data: {
            observations: [
              {
                id: "a1b2c3d4e5f6",
                content: "fresh",
                timestamp: "2025-01-01T00:00:00Z",
                relevance: "medium",
                sourceEntryIds: ["msg-2"],
                tokenCount: 10,
              },
            ],
          },
        },
      ],
    };

    // Reflector should see new pending batch even when cursor.state is "initial"
    expect(anyStageDue(entries, runtime, pending)).toBe(true);
  });
});

describe("anyStageDue cursor vs branch-marker coversUpToId (auto mode)", () => {
  test("reflector NOT due: marker after cursor but coversUpToId IS the cursor entry", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 10;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;

    // Cursor at msg-1. There's an OM_OBSERVATIONS_RECORDED marker AFTER msg-1
    // in the branch, but its coversUpToId IS msg-1 - data was already processed.
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "msg-1",
          observations: [{ id: "o1", content: "test", tokenCount: 10 }],
        },
      },
    ];
    runtime.advanceCursor("reflector", "msg-1", "empty");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });

  test("reflector IS due: marker after cursor with coversUpToId truly past cursor", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 10;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;

    // Cursor at msg-1. Marker's coversUpToId is msg-2 (truly after cursor) → new data.
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
      {
        type: "message",
        id: "msg-2",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "msg-2",
          observations: [{ id: "o1", content: "test", tokenCount: 10 }],
        },
      },
    ];
    runtime.advanceCursor("reflector", "msg-1", "empty");
    expect(anyStageDue(entries, runtime, undefined)).toBe(true);
  });

  test("dropper NOT due: marker after cursor but coversUpToId at cursor, pool too low", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 100000;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;

    // Cursor at obs-1. Marker at obs-2 after it, but coversUpToId is obs-1.
    // Observer + reflector not due → dropper check runs.
    // Pool is tiny → below 10% → dropper NOT due.
    const entries = [
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "msg-0",
          observations: [{ id: "o1", content: "a", tokenCount: 1 }],
        },
      },
      {
        type: "custom",
        id: "obs-2",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "obs-1",
          observations: [{ id: "o2", content: "b", tokenCount: 1 }],
        },
      },
    ];
    runtime.advanceCursor("dropper", "obs-1", "empty");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });

  test("dropper IS due: marker coversUpToId truly after cursor AND pool above threshold", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 5; // low enough that 6 tokens (> msg-2) passes the guard
    runtime.config.observationsPoolMaxTokens = 1000;
    runtime.config.dropperPressureThreshold = 0.99;
    runtime.config.reflectorInputMaxTokens = 1000;

    // Cursor at msg-1, new obs batch at obs-1 with coversUpToId msg-2 (after cursor).
    // tokensSince ≈ 6 > reflectAfterTokens(5) → passes token guard.
    // Pool: 500 tokens / 1000 max = 50% > 10% → dropper due.
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: { role: "user", content: [{ type: "text", text: "old" }] },
      },
      {
        type: "message",
        id: "msg-2",
        message: {
          role: "user",
          content: [{ type: "text", text: "new data after cursor" }],
        },
      },
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "msg-2",
          observations: [
            {
              id: "a1b2c3d4e5f6",
              content: "x".repeat(2000),
              timestamp: "2025-01-01T00:00:00Z",
              relevance: "medium",
              sourceEntryIds: ["msg-2"],
              tokenCount: 500,
            },
          ],
        },
      },
    ];
    runtime.advanceCursor("dropper", "msg-1", "empty");
    expect(anyStageDue(entries, runtime, undefined)).toBe(true);
  });

  test("dropper NOT due: new batches exist after cursor but token threshold not met", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 500; // need 500 tokens to pass guard
    runtime.config.observationsPoolMaxTokens = 1000;
    runtime.config.dropperPressureThreshold = 0.99;
    runtime.config.reflectorInputMaxTokens = 1000;

    // Cursor at msg-1. New obs batch at obs-1 with coversUpToId msg-2 (truly after cursor).
    // Pool: 500/1000 = 50% > 10%.
    // But only ~6 tokens since cursor < reflectAfterTokens(500) → dropper NOT due.
    const entries = [
      {
        type: "message",
        id: "msg-1",
        message: { role: "user", content: [{ type: "text", text: "old" }] },
      },
      {
        type: "message",
        id: "msg-2",
        message: {
          role: "user",
          content: [{ type: "text", text: "new data after cursor" }],
        },
      },
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "msg-2",
          observations: [
            {
              id: "a1b2c3d4e5f6",
              content: "x".repeat(2000),
              timestamp: "2025-01-01T00:00:00Z",
              relevance: "medium",
              sourceEntryIds: ["msg-2"],
              tokenCount: 500,
            },
          ],
        },
      },
    ];
    runtime.advanceCursor("dropper", "msg-1", "empty");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });
  test("reflector NOT due when state 'empty' and marker coversUpToId at cursor (exact production scenario)", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 100000;
    runtime.config.reflectAfterTokens = 10;
    runtime.config.observationsPoolMaxTokens = 100_000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;

    // Production scenario: cursor at source entry aea5b9b7 (state 'empty'),
    // observation marker 13c906d0 exists AFTER it but has coversUpToId: aea5b9b7.
    // The reflector already processed this data → should NOT be due.
    const entries = [
      {
        type: "message",
        id: "source-1",
        message: {
          role: "user",
          content: [{ type: "text", text: "x".repeat(200) }],
        },
      },
      {
        type: "custom",
        id: "ref-1",
        customType: "om.reflections.recorded",
        data: { coversUpToId: "first-obs", reflections: [] },
      },
      {
        type: "custom",
        id: "obs-1",
        customType: "om.observations.recorded",
        data: {
          coversUpToId: "source-1",
          observations: [{ id: "o1", content: "test", tokenCount: 10 }],
        },
      },
    ];
    runtime.advanceCursor("reflector", "source-1", "empty");
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });
});

describe("observer zero-chunk backoff", () => {
  /**
   * TDD validation: Can the zero-chunk observer re-fire bug manifest in our codebase?
   *
   * Analysis: The upstream test (PR #57) uses getContextUsage() to report provider-
   * reported token growth, making the observer due despite zero source tokens.
   * Our codebase does NOT have getContextUsage — we only check source entry tokens
   * via rawTokensAfterIndex(). This means:
   *
   * - Zero-chunk entries (empty content) = 0 source tokens
   * - Observer is due only when source tokens >= observeAfterTokens
   * - These are contradictory: you can't be due AND have zero tokens
   *
   * Therefore: the zero-chunk re-fire bug CANNOT manifest in our current architecture.
   * The observer never runs on zero-token entries, so it never re-fires on them.
   *
   * Verdict: Fix 3 (zero-chunk backoff) is NOT needed for our codebase.
   * The upstream only needs it because they have getContextUsage-based triggering.
   */
  test("zero-chunk re-fire bug cannot manifest — observer not due on zero-token entries", async () => {
    const { Runtime } = await import("../om/runtime.js");
    const { anyStageDue } = await import("../om/consolidation.js");
    const { observationsRecordedEntry, rawMessage } = await import("./fixtures/session.js");

    const runtime = new Runtime();
    runtime.config.observeAfterTokens = 5;
    runtime.config.reflectAfterTokens = 999999;
    runtime.config.observationsPoolMaxTokens = 1000;
    runtime.config.dropperPressureThreshold = 0.7;
    runtime.config.reflectorInputMaxTokens = 500;

    // Entries: raw-1 (10 tokens) + raw-2 (assistant with EMPTY content = 0 tokens) + obs-marker
    // Cursor at raw-1 → rawTokensAfterIndex counts 0 tokens from raw-2
    const entries = [
      rawMessage("raw-1", "a".repeat(40)), // ~10 tokens
      rawMessage("raw-2", "", {
        message: { role: "assistant", content: [], stopReason: "end_turn" },
      }),
      observationsRecordedEntry("obs-marker", {
        observations: [{ id: "o1", content: "test", tokenCount: 10 }],
        coversUpToId: "raw-1",
      }),
    ];

    // Cursor at raw-1 (index 0)
    runtime.advanceCursor("observer", "raw-1", "recorded");

    // Observer should NOT be due — rawTokensAfterIndex from cursor = 0 tokens
    expect(anyStageDue(entries, runtime, undefined)).toBe(false);
  });
});

// ── Repeated pipeline cycles over append-only source entries ────────────────

interface PipelineFixture {
  runtime: Runtime;
  entries: TestEntry[];
  run(): Promise<void>;
}

/**
 * Full `runConsolidationPipeline` fixture with stubbed workers and model
 * resolution. Only the observer is configured below threshold, so each cycle
 * exercises real cursor resolution, coverage measurement and cursor advance
 * without reflect/drop work.
 */
function makePipelineFixture(options: {
  observeAfterTokens: number;
  runtime?: Runtime;
  entries?: TestEntry[];
  modelRegistry?: ConsolidationCtx["modelRegistry"];
  useRuntimeModelResolver?: boolean;
  sessionModel?: ConsolidationCtx["model"];
  /** When set, the ctx exposes a UI so notifications are collected here. */
  notify?: (message: string, level?: string) => void;
}): PipelineFixture {
  const runtime = options.runtime ?? new Runtime();
  runtime.configLoaded = true;
  runtime.config.memory = true;
  runtime.config.observeAfterTokens = options.observeAfterTokens;
  runtime.config.reflectAfterTokens = 1_000_000;
  // A fixture that supplies a session model is exercising the session-fallback
  // path, which is opt-in: arm the precondition explicitly instead of relying
  // on the default.
  if (options.sessionModel !== undefined) runtime.config.sessionFallback = true;
  if (!options.useRuntimeModelResolver) {
    runtime.resolveModel = async () => ({
      ok: true as const,
      source: "candidate" as const,
      candidateConfig: { provider: "test", id: "model" },
      model: { provider: "test", id: "model", contextWindow: 1_000_000 },
      apiKey: "test",
    });
  }
  const entries = options.entries ?? [];
  const pi = createExtensionApiDouble({
    appendEntry: (customType, data) => {
      entries.push({
        type: "custom",
        id: `appended-${entries.length}`,
        parentId: entries.at(-1)?.id ?? null,
        timestamp: "2026-05-02T10:00:00.000Z",
        customType,
        data,
      });
    },
  });
  const ctx = {
    cwd: "/tmp",
    hasUI: options.notify !== undefined,
    ui: options.notify ? { notify: options.notify } : undefined,
    model: options.sessionModel,
    modelRegistry: options.modelRegistry ?? {},
    sessionManager: { getBranch: () => entries, getSessionId: () => "cursor-session" },
  };
  return {
    runtime,
    entries,
    run: async () => {
      await runConsolidationPipeline(pi, runtime, ctx, runtime.captureGeneration("cursor-session"));
    },
  };
}

/** One pipeline observer call input, failing loudly when the call never happened. */
function observerChunkArg(callIndex = 0): ObserverAgentInput {
  const call = agents.runObserver.mock.calls[callIndex];
  if (!call) {
    throw new Error(`observer ran ${agents.runObserver.mock.calls.length} time(s)`);
  }
  return call[0];
}

function dropperCallArg(callIndex = 0): DropperAgentInput {
  const call = agents.runDropper.mock.calls[callIndex];
  if (!call) throw new Error(`dropper ran ${agents.runDropper.mock.calls.length} time(s)`);
  return call[0];
}

const smallSource = (id: string) => rawMessage(id, `SMALL-${id} ${"x".repeat(120)}`);

beforeEach(() => {
  agents.runObserver.mockReset();
  agents.runObserver.mockResolvedValue({
    observations: [],
    emptyReason: { kind: "no_new_content" as const },
    coverageComplete: true,
  });
  agents.runReflector.mockReset();
  agents.runReflector.mockResolvedValue({ reflections: [] });
  agents.runDropper.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  rmSync(cursorTestDir, { recursive: true, force: true });
});

describe("worker attempt hard timeout", () => {
  test("observer falls through to the next model after the deadline", async () => {
    vi.useFakeTimers();
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      useRuntimeModelResolver: true,
      modelRegistry: {
        find: (provider: string, id: string) => ({ provider, id, contextWindow: 1_000_000 }),
        getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test" }),
        hasConfiguredAuth: () => true,
      },
    });
    fixture.runtime.config.workerAttemptTimeoutMs = 100;
    // cooldownHours: 0 tracks the stalled primary in-memory for this stage
    // only (no cooldown-file writes); the real resolver then skips it.
    fixture.runtime.config.observerModel = { provider: "test", id: "stalled", cooldownHours: 0 };
    fixture.runtime.config.observerFallbackModels = [{ provider: "test", id: "fallback" }];
    agents.runObserver
      .mockImplementationOnce((input) => {
        const signal = input.signal;
        if (!signal) return Promise.reject(new Error("observer did not receive an attempt signal"));
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      })
      .mockResolvedValueOnce({
        observations: [],
        emptyReason: { kind: "no_new_content" as const },
        coverageComplete: true,
      });
    fixture.entries.push(rawMessage("source-1", "x".repeat(40_000)));

    const pipeline = fixture.run();
    await vi.advanceTimersByTimeAsync(100);
    await pipeline;

    // The real resolver only skips "stalled" because its timeout was tracked
    // in-cycle, so this call sequence proves the fallback chain engaged.
    expect(agents.runObserver.mock.calls.map(([input]) => input.model?.id)).toEqual([
      "stalled",
      "fallback",
    ]);
  });

  test("a configured timeout still falls through when config changes mid-attempt", async () => {
    vi.useFakeTimers();
    let signalAuthStarted: (() => void) | undefined;
    let releaseAuth: (() => void) | undefined;
    const authStarted = new Promise<void>((resolve) => {
      signalAuthStarted = resolve;
    });
    const authGate = new Promise<void>((resolve) => {
      releaseAuth = resolve;
    });
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      useRuntimeModelResolver: true,
      modelRegistry: {
        find: (provider: string, id: string) => ({ provider, id, contextWindow: 1_000_000 }),
        getApiKeyAndHeaders: async () => {
          signalAuthStarted?.();
          await authGate;
          return { ok: true, apiKey: "test" };
        },
        hasConfiguredAuth: () => true,
      },
    });
    fixture.runtime.config.workerAttemptTimeoutMs = 100;
    fixture.runtime.config.observerModel = {
      provider: "test",
      id: "stalled",
      cooldownHours: 0,
    };
    agents.runObserver
      .mockImplementationOnce((input) => {
        const signal = input.signal;
        if (!signal) return Promise.reject(new Error("observer did not receive an attempt signal"));
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      })
      .mockResolvedValueOnce({
        observations: [],
        emptyReason: { kind: "no_new_content" as const },
        coverageComplete: true,
      });
    fixture.entries.push(rawMessage("source-1", "x".repeat(40_000)));

    const pipeline = fixture.run();
    await authStarted;
    fixture.runtime.config.observerModel = { provider: "test", id: "replacement" };
    releaseAuth?.();
    await vi.advanceTimersByTimeAsync(100);
    await pipeline;

    expect(agents.runObserver.mock.calls.map(([input]) => input.model?.id)).toEqual([
      "stalled",
      "replacement",
    ]);
  });

  test("session cancellation does not resolve a fallback model", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 100 });
    fixture.runtime.startSession("cursor-session");
    fixture.runtime.config.workerAttemptTimeoutMs = 60_000;
    const resolveModel = vi.fn(async () => ({
      ok: true as const,
      source: "candidate" as const,
      candidateConfig: { provider: "test", id: "stalled" },
      model: { provider: "test", id: "stalled", contextWindow: 1_000_000 },
      apiKey: "test",
    }));
    fixture.runtime.resolveModel = resolveModel;
    agents.runObserver.mockImplementationOnce(async () => await new Promise<never>(() => {}));
    fixture.entries.push(rawMessage("source-1", "x".repeat(40_000)));

    const pipeline = fixture.run();
    await vi.waitFor(() => expect(agents.runObserver).toHaveBeenCalledOnce());
    fixture.runtime.startSession("next-session");
    await pipeline;

    expect(resolveModel).toHaveBeenCalledOnce();
  });

  test("a timed-out session model is not retried within the same stage", async () => {
    vi.useFakeTimers();
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      useRuntimeModelResolver: true,
      sessionModel: { provider: "test", id: "session-model", contextWindow: 1_000_000 },
      modelRegistry: {
        getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test" }),
        hasConfiguredAuth: () => true,
      },
    });
    fixture.runtime.config.workerAttemptTimeoutMs = 100;
    const resolveModel = vi.spyOn(fixture.runtime, "resolveModel");
    agents.runObserver.mockImplementation((input) => {
      const signal = input.signal;
      if (!signal) return Promise.reject(new Error("observer did not receive an attempt signal"));
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    });
    fixture.entries.push(rawMessage("source-1", "x".repeat(40_000)));

    const pipeline = fixture.run();
    // Buggy behavior: every one of the MAX_STAGE_ATTEMPTS retries burns the
    // full 100 ms deadline, so all attempts complete within 2 s of fake time.
    await vi.advanceTimersByTimeAsync(2_000);
    await pipeline;

    // The session model has no fallback chain — a timeout must exhaust the
    // stage immediately instead of re-running the same stalled model.
    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    expect(resolveModel).toHaveBeenCalledTimes(1);
  });

  test("a timed-out candidate identical to the session model is not retried via session fallback", async () => {
    vi.useFakeTimers();
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      useRuntimeModelResolver: true,
      sessionModel: { provider: "test", id: "stalled" },
      modelRegistry: {
        find: (provider: string, id: string) => ({ provider, id, contextWindow: 1_000_000 }),
        getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test" }),
        hasConfiguredAuth: () => true,
      },
    });
    fixture.runtime.config.workerAttemptTimeoutMs = 100;
    // Configured candidate shares provider/id with the session model. Its
    // timeout is tracked in-cycle (cooldownHours: 0); without the fix the
    // resolver's session fallback returned the identical stalled model and
    // findCandidateConfig matched the configured entry — ten retries.
    fixture.runtime.config.observerModel = { provider: "test", id: "stalled", cooldownHours: 0 };
    fixture.runtime.config.observerFallbackModels = [];
    agents.runObserver.mockImplementation((input) => {
      const signal = input.signal;
      if (!signal) return Promise.reject(new Error("observer did not receive an attempt signal"));
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    });
    fixture.entries.push(rawMessage("source-1", "x".repeat(40_000)));

    const pipeline = fixture.run();
    await vi.advanceTimersByTimeAsync(2_000);
    await pipeline;

    expect(agents.runObserver).toHaveBeenCalledTimes(1);
  });

  test("a timed-out session model is not retried in the reflector stage", async () => {
    vi.useFakeTimers();
    const fixture = makePipelineFixture({
      observeAfterTokens: 100_000,
      useRuntimeModelResolver: true,
      sessionModel: { provider: "test", id: "session-model", contextWindow: 1_000_000 },
      modelRegistry: {
        getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test" }),
        hasConfiguredAuth: () => true,
      },
      entries: [
        rawMessage("big-1", "x".repeat(40_000)),
        {
          type: "custom",
          id: "obs-1",
          customType: "om.observations.recorded",
          data: {
            coversUpToId: "big-1",
            observations: [{ id: "o1", content: "a".repeat(100), tokenCount: 25 }],
          },
        },
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    fixture.runtime.config.workerAttemptTimeoutMs = 100;
    const resolveModel = vi.spyOn(fixture.runtime, "resolveModel");
    agents.runReflector.mockImplementation((input) => {
      const signal = input.signal;
      if (!signal) return Promise.reject(new Error("reflector did not receive an attempt signal"));
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    });

    const pipeline = fixture.run();
    await vi.advanceTimersByTimeAsync(2_000);
    await pipeline;

    expect(agents.runObserver).not.toHaveBeenCalled();
    expect(agents.runReflector).toHaveBeenCalledTimes(1);
    expect(resolveModel).toHaveBeenCalledTimes(1);
  });

  test("a timed-out session model is not retried in the dropper stage", async () => {
    vi.useFakeTimers();
    const fixture = makePipelineFixture({
      observeAfterTokens: 100_000,
      useRuntimeModelResolver: true,
      sessionModel: { provider: "test", id: "session-model", contextWindow: 1_000_000 },
      modelRegistry: {
        getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "test" }),
        hasConfiguredAuth: () => true,
      },
      entries: [
        rawMessage("big-1", "x".repeat(40_000)),
        {
          type: "custom",
          id: "obs-1",
          customType: "om.observations.recorded",
          data: {
            coversUpToId: "big-1",
            observations: [{ id: "o1", content: "a".repeat(100), tokenCount: 25 }],
          },
        },
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    fixture.runtime.config.workerAttemptTimeoutMs = 100;
    // Reflector resolves and completes empty so the pipeline reaches the dropper.
    agents.runReflector.mockResolvedValue({ reflections: [] });
    agents.runDropper.mockImplementation((input) => {
      const signal = input.signal;
      if (!signal) return Promise.reject(new Error("dropper did not receive an attempt signal"));
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    });

    const pipeline = fixture.run();
    await vi.advanceTimersByTimeAsync(2_000);
    await pipeline;

    expect(agents.runReflector).toHaveBeenCalledTimes(1);
    expect(agents.runDropper).toHaveBeenCalledTimes(1);
  });
});

describe("observer error after a kept close", () => {
  function keptCloseFixture(errorAfterClose: string) {
    const notices: Array<{ message: string; level?: string }> = [];
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      entries: [rawMessage("big-1", "x".repeat(40_000))],
      notify: (message, level) => notices.push({ message, level }),
    });
    const retryable = vi
      .spyOn(fixture.runtime, "recordRetryableError")
      .mockImplementation(() => {});
    agents.runObserver.mockResolvedValue({
      observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["big-1"] })],
      errorAfterClose,
    });
    return { fixture, notices, retryable };
  }

  test("a deterministic error keeps the chunk and cools the model down", async () => {
    const { fixture, notices, retryable } = keptCloseFixture("HTTP 401 Unauthorized");

    await fixture.run();

    expect(fixture.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "recorded" });
    expect(retryable).toHaveBeenCalledWith(
      { provider: "test", id: "model" },
      expect.objectContaining({ message: "Observer API error: HTTP 401 Unauthorized" }),
      "observer",
    );
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (deterministic error"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("Unauthorized"))).toBe(false);
  });

  test("a bare status code is classified like the throw path", async () => {
    const { fixture, retryable } = keptCloseFixture("401");

    await fixture.run();

    expect(retryable).toHaveBeenCalledWith(
      { provider: "test", id: "model" },
      expect.objectContaining({ message: "Observer API error: 401" }),
      "observer",
    );
  });

  test("a bare retryable code is not treated as deterministic", async () => {
    const { fixture, notices, retryable } = keptCloseFixture("429");

    await fixture.run();

    expect(retryable).not.toHaveBeenCalled();
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (transient error"),
      level: "warning",
    });
  });

  test("a status-shaped token count is not treated as a status code", async () => {
    const { fixture, notices, retryable } = keptCloseFixture("processed 401 rows");

    await fixture.run();

    expect(retryable).not.toHaveBeenCalled();
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (transient error"),
      level: "warning",
    });
  });

  test("a deterministic error on the session model cools that model down", async () => {
    const { fixture, notices, retryable } = keptCloseFixture("HTTP 401 Unauthorized");
    const sessionModel = { provider: "test", id: "session", contextWindow: 1_000_000 };
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: sessionModel,
      apiKey: "test",
    });
    const deterministic = vi
      .spyOn(fixture.runtime, "recordDeterministicError")
      .mockImplementation(() => {});

    await fixture.run();

    expect(fixture.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "recorded" });
    expect(retryable).toHaveBeenCalledWith(undefined, expect.any(Error), "observer");
    expect(deterministic).toHaveBeenCalledWith(
      sessionModel,
      expect.objectContaining({ message: "Observer API error: HTTP 401 Unauthorized" }),
      "observer",
      undefined,
    );
    expect(notices).toContainEqual({
      message: expect.stringContaining("model cooled down; details in cooldown log"),
      level: "warning",
    });
  });

  test("thinking-only cooldownHours: 0 reports no cooldown for a kept session close", async () => {
    const { fixture, notices } = keptCloseFixture("HTTP 401 Unauthorized");
    const sessionModel = { provider: "test", id: "session", contextWindow: 1_000_000 };
    const stageModel = { thinking: "low" as const, cooldownHours: 0 };
    fixture.runtime.config.observerModel = stageModel;
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: sessionModel,
      apiKey: "test",
    });
    const deterministic = vi.spyOn(fixture.runtime, "recordDeterministicError");

    await fixture.run();

    expect(deterministic).toHaveBeenCalledWith(
      sessionModel,
      expect.objectContaining({ message: "Observer API error: HTTP 401 Unauthorized" }),
      "observer",
      stageModel,
    );
    expect(notices).toContainEqual({
      message: expect.stringContaining("deterministic error; no cooldown recorded"),
      level: "warning",
    });
    expect(notices.some((notice) => notice.message.includes("details in cooldown log"))).toBe(
      false,
    );
    expect(existsSync(cooldownFile)).toBe(false);
  });

  test("a session model with no coolable identity does not claim a cooldown log entry", async () => {
    const { fixture, notices } = keptCloseFixture("HTTP 401 Unauthorized");
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: { contextWindow: 1_000_000 },
      apiKey: "test",
    });

    await fixture.run();

    expect(notices).toContainEqual({
      message: expect.stringContaining("no cooldown recorded"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("details in cooldown log"))).toBe(false);
  });

  test("a transient error keeps the chunk and only warns", async () => {
    const { fixture, notices, retryable } = keptCloseFixture("Stream connection severed");

    await fixture.run();

    expect(fixture.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "recorded" });
    expect(retryable).not.toHaveBeenCalled();
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (transient error"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("severed"))).toBe(false);
  });

  test("a transient error points at the debug log only when debugLog is on", async () => {
    const { fixture, notices } = keptCloseFixture("Stream connection severed");
    fixture.runtime.config.debugLog = true;

    await fixture.run();

    expect(notices).toContainEqual({
      message: expect.stringContaining("details in debug log"),
      level: "warning",
    });
  });

  test("a transient error does not promise a debug log entry when debugLog is off", async () => {
    const { fixture, notices } = keptCloseFixture("Stream connection severed");

    await fixture.run();

    expect(fixture.runtime.config.debugLog).toBe(false);
    expect(notices).toContainEqual({
      message: expect.stringContaining("enable debugLog for details"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("details in debug log"))).toBe(false);
  });

  test("a cooldownHours-0 candidate does not claim a cooldown log entry", async () => {
    const { fixture, notices } = keptCloseFixture("HTTP 401 Unauthorized");
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "candidate" as const,
      candidateConfig: { provider: "test", id: "model", cooldownHours: 0 },
      model: { provider: "test", id: "model", contextWindow: 1_000_000 },
      apiKey: "test",
    });

    await fixture.run();

    expect(notices).toContainEqual({
      message: expect.stringContaining("no cooldown recorded"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("cooldown log"))).toBe(false);
  });
});

describe("reflector error after a kept close", () => {
  function keptReviewFixture(errorAfterClose: string) {
    const notices: Array<{ message: string; level?: string }> = [];
    const fixture = makePipelineFixture({
      observeAfterTokens: 100_000,
      notify: (message, level) => notices.push({ message, level }),
      entries: [
        rawMessage("big-1", "x".repeat(40_000)),
        observationsRecordedEntry("obs-1", {
          coversUpToId: "big-1",
          observations: [observation("aaaaaaaaaaaa", { tokenCount: 25 })],
        }),
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    const retryable = vi
      .spyOn(fixture.runtime, "recordRetryableError")
      .mockImplementation(() => {});
    const deterministic = vi
      .spyOn(fixture.runtime, "recordDeterministicError")
      .mockImplementation(() => {});
    agents.runReflector.mockResolvedValue({
      reflections: [reflection("rrrrrrrrrrrr", ["aaaaaaaaaaaa"])],
      errorAfterClose,
    });
    return { fixture, notices, retryable, deterministic };
  }

  test("a deterministic error keeps the review and cools the model down", async () => {
    const { fixture, notices, retryable } = keptReviewFixture("HTTP 401 Unauthorized");

    await fixture.run();

    expect(fixture.runtime.getCursor("reflector")).toEqual({
      entryId: "big-1",
      state: "recorded",
    });
    expect(retryable).toHaveBeenCalledWith(
      { provider: "test", id: "model" },
      expect.objectContaining({ message: "Reflector API error: HTTP 401 Unauthorized" }),
      "reflector",
    );
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (deterministic error"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("Unauthorized"))).toBe(false);
  });

  test("a bare status code is classified like the throw path", async () => {
    const { fixture, retryable } = keptReviewFixture("401");

    await fixture.run();

    expect(retryable).toHaveBeenCalledWith(
      { provider: "test", id: "model" },
      expect.objectContaining({ message: "Reflector API error: 401" }),
      "reflector",
    );
  });

  test("a bare retryable code is not treated as deterministic", async () => {
    const { fixture, notices, retryable } = keptReviewFixture("429");

    await fixture.run();

    expect(retryable).not.toHaveBeenCalled();
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (transient error"),
      level: "warning",
    });
  });

  test("a status-shaped token count is not treated as a status code", async () => {
    const { fixture, notices, retryable } = keptReviewFixture("processed 401 rows");

    await fixture.run();

    expect(retryable).not.toHaveBeenCalled();
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (transient error"),
      level: "warning",
    });
  });

  test("a deterministic error on the session model cools that model down", async () => {
    const { fixture, retryable, deterministic } = keptReviewFixture("HTTP 401 Unauthorized");
    const sessionModel = { provider: "test", id: "session", contextWindow: 1_000_000 };
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: sessionModel,
      apiKey: "test",
    });

    await fixture.run();

    expect(fixture.runtime.getCursor("reflector")).toEqual({
      entryId: "big-1",
      state: "recorded",
    });
    expect(retryable).toHaveBeenCalledWith(undefined, expect.any(Error), "reflector");
    expect(deterministic).toHaveBeenCalledWith(
      sessionModel,
      expect.objectContaining({ message: "Reflector API error: HTTP 401 Unauthorized" }),
      "reflector",
      undefined,
    );
  });

  test("thinking-only cooldownHours: 0 reports no cooldown for a kept session review", async () => {
    const { fixture, notices, deterministic } = keptReviewFixture("HTTP 401 Unauthorized");
    deterministic.mockRestore();
    const recordDeterministic = vi.spyOn(fixture.runtime, "recordDeterministicError");
    const sessionModel = { provider: "test", id: "session", contextWindow: 1_000_000 };
    const stageModel = { thinking: "low" as const, cooldownHours: 0 };
    fixture.runtime.config.reflectorModel = stageModel;
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: sessionModel,
      apiKey: "test",
    });

    await fixture.run();

    expect(recordDeterministic).toHaveBeenCalledWith(
      sessionModel,
      expect.objectContaining({ message: "Reflector API error: HTTP 401 Unauthorized" }),
      "reflector",
      stageModel,
    );
    expect(notices).toContainEqual({
      message: expect.stringContaining("deterministic error; no cooldown recorded"),
      level: "warning",
    });
    expect(notices.some((notice) => notice.message.includes("details in cooldown log"))).toBe(
      false,
    );
    expect(existsSync(cooldownFile)).toBe(false);
  });

  test("a session model with no coolable identity does not claim a cooldown log entry", async () => {
    const { fixture, notices } = keptReviewFixture("HTTP 401 Unauthorized");
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: { contextWindow: 1_000_000 },
      apiKey: "test",
    });

    await fixture.run();

    expect(notices).toContainEqual({
      message: expect.stringContaining("no cooldown recorded"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("details in cooldown log"))).toBe(false);
  });

  test("a transient error keeps the review and only warns", async () => {
    const { fixture, notices, retryable } = keptReviewFixture("Stream connection severed");

    await fixture.run();

    expect(fixture.runtime.getCursor("reflector")).toEqual({
      entryId: "big-1",
      state: "recorded",
    });
    expect(retryable).not.toHaveBeenCalled();
    expect(notices).toContainEqual({
      message: expect.stringContaining("later turn failed (transient error"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("severed"))).toBe(false);
  });

  test("a cooldownHours-0 candidate does not claim a cooldown log entry", async () => {
    const { fixture, notices } = keptReviewFixture("HTTP 401 Unauthorized");
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "candidate" as const,
      candidateConfig: { provider: "test", id: "model", cooldownHours: 0 },
      model: { provider: "test", id: "model", contextWindow: 1_000_000 },
      apiKey: "test",
    });

    await fixture.run();

    expect(notices).toContainEqual({
      message: expect.stringContaining("no cooldown recorded"),
      level: "warning",
    });
    expect(notices.some((n) => n.message.includes("cooldown log"))).toBe(false);
  });
});

describe("observer turn-cap exhaustion", () => {
  const turnCapError = () => new WorkerStreamError("Observer turn cap exhausted", 3, true);

  test("a session model that exhausts the cap is not retried within the stage", async () => {
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      entries: [rawMessage("big-1", "x".repeat(40_000))],
    });
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: { provider: "test", id: "session", contextWindow: 1_000_000 },
      apiKey: "test",
    });
    agents.runObserver.mockRejectedValue(turnCapError());

    await fixture.run();

    // The cap is a config limit: re-running the same model on the same chunk
    // would burn another full budget, so the stage stops after one attempt.
    expect(agents.runObserver).toHaveBeenCalledTimes(1);
  });

  test("a candidate that exhausts the cap is skipped in-cycle without a persisted cooldown", async () => {
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      entries: [rawMessage("big-1", "x".repeat(40_000))],
    });
    const retryable = vi
      .spyOn(fixture.runtime, "recordRetryableError")
      .mockImplementation(() => {});
    const skip = vi.spyOn(fixture.runtime, "skipFailedForCycle").mockImplementation(() => {});
    agents.runObserver.mockRejectedValue(turnCapError());

    await fixture.run();

    // The turn cap is a config/input-size limit: the fallback chain is tried
    // in-cycle, but the model is never benched via a persisted cooldown.
    expect(retryable).not.toHaveBeenCalled();
    expect(skip).toHaveBeenCalled();
    expect(agents.runObserver.mock.calls.length).toBeGreaterThan(1);
  });
});

/** Entries that make the reflector due and the dropper due, but not the observer. */
const workerStageEntries = [
  rawMessage("big-1", "x".repeat(40_000)),
  {
    type: "custom",
    id: "obs-1",
    customType: "om.observations.recorded",
    data: {
      coversUpToId: "big-1",
      observations: [{ id: "o1", content: "a".repeat(100), tokenCount: 25 }],
    },
  },
] as const;

function workerStageFixture(source: "session" | "candidate") {
  const fixture = makePipelineFixture({
    observeAfterTokens: 100_000,
    entries: workerStageEntries as unknown as TestEntry[],
  });
  fixture.runtime.config.reflectAfterTokens = 100;
  if (source === "session") {
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "session" as const,
      model: { provider: "test", id: "session", contextWindow: 1_000_000 },
      apiKey: "test",
    });
  }
  return fixture;
}

describe("reflector turn-cap exhaustion", () => {
  const turnCapError = () =>
    new WorkerStreamError(
      "Reflector turn cap exhausted: 3 reflections recorded with no complete=true close",
      3,
      true,
    );

  test("a session model that exhausts the cap is not retried within the stage", async () => {
    const fixture = workerStageFixture("session");
    agents.runReflector.mockRejectedValue(turnCapError());

    await fixture.run();

    // `agentMaxTurns` is global config: a retry spends another whole budget on
    // an identical outcome instead of reporting the exhausted budget.
    expect(agents.runReflector).toHaveBeenCalledTimes(1);
  });

  test("a candidate that exhausts the cap skips in-cycle and the fallback is tried", async () => {
    const fixture = workerStageFixture("candidate");
    const retryable = vi
      .spyOn(fixture.runtime, "recordRetryableError")
      .mockImplementation(() => {});
    const skip = vi.spyOn(fixture.runtime, "skipFailedForCycle");
    let attempt = 0;
    fixture.runtime.resolveModel = async () => {
      const id = attempt++ === 0 ? "primary" : "fallback";
      return {
        ok: true as const,
        source: "candidate" as const,
        candidateConfig: { provider: "test", id },
        model: { provider: "test", id, contextWindow: 1_000_000 },
        apiKey: "test",
      };
    };
    agents.runReflector
      .mockRejectedValueOnce(turnCapError())
      .mockResolvedValue({ reflections: [] });

    await fixture.run();

    expect(retryable).not.toHaveBeenCalled();
    expect(skip).toHaveBeenCalledWith({ provider: "test", id: "primary" }, "turn_cap");
    expect(agents.runReflector.mock.calls.map(([input]) => input.model?.id)).toEqual([
      "primary",
      "fallback",
    ]);
  });
});

describe("dropper turn-cap exhaustion", () => {
  const turnCapError = () =>
    new WorkerStreamError("Dropper turn cap exhausted: 3 drop candidates recorded", 3, true);

  test("a session model that exhausts the cap is not retried within the stage", async () => {
    const fixture = workerStageFixture("session");
    agents.runReflector.mockResolvedValue({ reflections: [] });
    agents.runDropper.mockRejectedValue(turnCapError());

    await fixture.run();

    expect(agents.runDropper).toHaveBeenCalledTimes(1);
  });

  test("a candidate that exhausts the cap skips in-cycle and the fallback is tried", async () => {
    const fixture = workerStageFixture("candidate");
    agents.runReflector.mockResolvedValue({ reflections: [] });
    const retryable = vi
      .spyOn(fixture.runtime, "recordRetryableError")
      .mockImplementation(() => {});
    const skip = vi.spyOn(fixture.runtime, "skipFailedForCycle");
    fixture.runtime.resolveModel = async () => {
      const id = agents.runDropper.mock.calls.length === 0 ? "primary" : "fallback";
      return {
        ok: true as const,
        source: "candidate" as const,
        candidateConfig: { provider: "test", id },
        model: { provider: "test", id, contextWindow: 1_000_000 },
        apiKey: "test",
      };
    };
    agents.runDropper.mockRejectedValueOnce(turnCapError()).mockResolvedValue([]);

    await fixture.run();

    expect(retryable).not.toHaveBeenCalled();
    expect(skip).toHaveBeenCalledWith({ provider: "test", id: "primary" }, "turn_cap");
    expect(agents.runDropper.mock.calls.map(([input]) => input.model?.id)).toEqual([
      "primary",
      "fallback",
    ]);
  });
});

describe("worker stream options", () => {
  test("forwards the session id and cache retention to every memory worker", async () => {
    const fixture = makePipelineFixture({
      observeAfterTokens: 100,
      entries: [rawMessage("big-1", "x".repeat(40_000))],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    fixture.runtime.config.cacheRetention = "long";
    agents.runObserver.mockResolvedValue({
      observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["big-1"], tokenCount: 8_000 })],
    });
    agents.runReflector.mockResolvedValue({
      reflections: [reflection("rrrrrrrrrrrr", ["aaaaaaaaaaaa"])],
    });
    agents.runDropper.mockResolvedValue([]);

    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledOnce();
    expect(agents.runReflector).toHaveBeenCalledOnce();
    expect(agents.runDropper).toHaveBeenCalledOnce();
    for (const calls of [
      agents.runObserver.mock.calls,
      agents.runReflector.mock.calls,
      agents.runDropper.mock.calls,
    ]) {
      expect(calls[0]?.[0]).toMatchObject({
        sessionId: "cursor-session",
        cacheRetention: "long",
      });
    }
  });
});

describe("repeated consolidation pipeline cycles", () => {
  test("never observes below threshold, then covers every accumulated source entry", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 5_000 });

    for (let cycle = 0; cycle < 5; cycle += 1) {
      fixture.entries.push(smallSource(`small-${cycle}`));
      await fixture.run();
      expect(agents.runObserver).not.toHaveBeenCalled();
      // Nothing measured yet: no cursor may claim the small additions as done.
      expect(fixture.runtime.getCursor("observer")).toBeUndefined();
    }

    const lowTokens = fixture.entries.map((entry) => entry.id);
    fixture.entries.push(rawMessage("big-1", `BIG-1 ${"y".repeat(40_000)}`));
    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    const input = observerChunkArg();
    // The earliest small addition is still observed once the threshold is crossed.
    expect(input.chunk).toContain("SMALL-small-0");
    expect(input.chunk).toContain("BIG-1");
    expect(input.allowedSourceEntryIds).toEqual([...lowTokens, "big-1"]);
    // Empty outcome: coverage advances to the last measured source entry.
    expect(fixture.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "empty" });
  });

  test("a not-due cycle keeps later small additions pending for the next due cycle", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 5_000 });
    fixture.entries.push(rawMessage("big-1", `BIG-1 ${"y".repeat(40_000)}`));
    await fixture.run();
    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    expect(fixture.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "empty" });

    // Below threshold again: the not-due branch anchors on measured coverage only.
    fixture.entries.push(smallSource("pending"));
    await fixture.run();
    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    expect(fixture.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "not_due" });

    fixture.entries.push(rawMessage("big-2", `BIG-2 ${"z".repeat(40_000)}`));
    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledTimes(2);
    const input = observerChunkArg(1);
    // The small addition skipped by the not-due cycle is observed, not dropped.
    expect(input.chunk).toContain("SMALL-pending");
    expect(input.chunk).toContain("BIG-2");
    expect(input.allowedSourceEntryIds).toEqual(["pending", "big-2"]);
  });

  test("records coverage from a recorded outcome and does not re-observe it", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 5_000 });
    agents.runObserver.mockResolvedValue({
      observations: [
        {
          id: "aaaaaaaaaaaa",
          content: "Coverage for the first measured chunk",
          timestamp: "2026-05-02T10:00:00.000Z",
          relevance: "medium",
          sourceEntryIds: ["big-1"],
          supportingObservationIds: ["aaaaaaaaaaaa"],
          tokenCount: 6,
        },
      ],
    });
    fixture.entries.push(rawMessage("big-1", `BIG-1 ${"y".repeat(40_000)}`));
    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    expect(fixture.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "recorded" });
    const recorded = fixture.entries.filter(
      (entry) => entry.customType === "om.observations.recorded",
    );
    expect(recorded).toHaveLength(1);
    expect(recorded[0]?.data).toMatchObject({ coversUpToId: "big-1" });

    await fixture.run();
    expect(agents.runObserver).toHaveBeenCalledTimes(1);
  });

  test("a restored not-due cursor still owns its unobserved backlog", async () => {
    const entries: TestEntry[] = [
      compactionEntry("c0", { firstKeptEntryId: "m1", summary: "prior work" }),
      smallSource("m1"),
    ];
    const first = makePipelineFixture({ observeAfterTokens: 5_000, entries });
    await first.run();

    expect(agents.runObserver).not.toHaveBeenCalled();
    // The compaction anchor keeps the below-threshold addition pending.
    expect(first.runtime.getCursor("observer")).toEqual({ entryId: "c0", state: "not_due" });
    first.runtime.saveCursorsToPending("cursor-session");

    // A fresh runtime restores the persisted cursor before the next cycle.
    const restored = makePipelineFixture({ observeAfterTokens: 5_000, entries });
    restored.runtime.loadCursorsFromPending("cursor-session");
    expect(restored.runtime.getCursor("observer")).toEqual({ entryId: "c0", state: "not_due" });

    entries.push(rawMessage("big-1", `BIG-1 ${"y".repeat(40_000)}`));
    await restored.run();

    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    const input = observerChunkArg();
    expect(input.chunk).toContain("SMALL-m1");
    expect(input.chunk).toContain("BIG-1");
    expect(input.allowedSourceEntryIds).toEqual(["m1", "big-1"]);
    expect(restored.runtime.getCursor("observer")).toEqual({ entryId: "big-1", state: "empty" });
  });
});

describe("capSourceEntriesToTokens", () => {
  // F1 (work_docs/plan-observer-coverage-completion.md): the cap keeps the
  // OLDEST contiguous prefix, so the stage's coversUpToId — the last kept
  // entry — can never claim entries the model was never shown. The old
  // newest-first suffix kept the branch tip while silently dropping older
  // entries, and the cursor then jumped over them.

  test("custom_message with string content contributes tokens (not 0)", () => {
    // Before the fix, custom_message counted as 0 tokens, so the cap
    // would keep all of these. With the prefix walk each custom_message is
    // sized correctly and the cap stops at the entry that overflows.
    const entries = [
      rawMessage("m0", "x".repeat(200)),
      textCustomMessage("cm-1", "y".repeat(100)),
      textCustomMessage("cm-2", "y".repeat(100)),
      textCustomMessage("cm-3", "y".repeat(100)),
      textCustomMessage("cm-4", "y".repeat(100)),
      textCustomMessage("cm-5", "y".repeat(100)),
    ];
    const result = capSourceEntriesToTokens(entries, 80);
    // Prefix walk: rawMessage ≈ 50, cm-1 → 75 ≤ 80, cm-2 would push to
    // 100 > 80 → stop. A 0-token custom_message estimate would keep all five.
    expect(result.map((e) => e.id)).toEqual(["m0", "cm-1"]);
  });

  test("custom_message with array content contributes tokens", () => {
    const entries = [
      rawMessage("m0", "x".repeat(200)),
      customMessage("cm-1", [
        { type: "text", text: "part one " },
        { type: "text", text: "part two" },
      ]),
      customMessage("cm-2", [
        { type: "text", text: "part three " },
        { type: "text", text: "part four" },
      ]),
    ];
    const result = capSourceEntriesToTokens(entries, 55);
    // Each array custom_message ≈ 5 tokens. rawMessage ≈ 50 tokens.
    // Prefix: m0 → 50, cm-1 → 55 ≤ 55, cm-2 would push to 60 > 55 → stop.
    // A 0-token estimate would keep cm-2 as well.
    expect(result.map((e) => e.id)).toEqual(["m0", "cm-1"]);
  });

  test("message entries are still capped correctly", () => {
    const entries = [
      rawMessage("m1", "x".repeat(200)), // ~50 tokens
      rawMessage("m2", "x".repeat(200)), // ~50 tokens
      rawMessage("m3", "x".repeat(200)), // ~50 tokens
    ];
    const result = capSourceEntriesToTokens(entries, 100);
    // Prefix: m1 → 50, m2 → 100 ≤ 100, m3 would push to 150 > 100 → stop.
    expect(result.map((e) => e.id)).toEqual(["m1", "m2"]);
  });

  test("branch_summary entries are still capped correctly", () => {
    const entries = [
      rawMessage("old", "ignored old message"), // ~5 tokens
      branchSummary("bs-1", "x".repeat(800)), // ~200 tokens
    ];
    const result = capSourceEntriesToTokens(entries, 100);
    // The small old message fits; bs-1 (≈200) overflows the 100-token budget.
    // A 0-token branch_summary estimate would keep bs-1 as well.
    expect(result.map((e) => e.id)).toEqual(["old"]);
  });

  test("cap respects maxTokens across mixed entry types", () => {
    const entries = [
      rawMessage("m1", "a".repeat(400)), // ~100 tokens
      textCustomMessage("cm1", "b".repeat(400)), // ~100 tokens
      branchSummary("bs1", "c".repeat(400)), // ~100 tokens
      rawMessage("m2", "d".repeat(400)), // ~100 tokens
    ];
    // Prefix walk: m1 → 100, cm1 → 200, bs1 → 300 ≤ 300; m2 would push to 400.
    const result = capSourceEntriesToTokens(entries, 300);
    expect(result.map((e) => e.id)).toEqual(["m1", "cm1", "bs1"]);
  });

  test("oversized first entry is still included (first-entry guard)", () => {
    const entries = [
      rawMessage("big", "x".repeat(12_000)), // ~3000 tokens, far exceeds budget
      rawMessage("after", "y"),
    ];
    const result = capSourceEntriesToTokens(entries, 100);
    // A single oversized FIRST entry is kept (kept.length === 0) so a model
    // that can fit it still makes progress; the walk stops right after it.
    expect(result.map((e) => e.id)).toEqual(["big"]);
  });

  test("blackhole-pre-compaction-output custom entries contribute 0 tokens", () => {
    // PR #103 cosmetic entries are plain `custom` entries, never `custom_message`.
    // They must not add to the token budget, even if present in the input.
    const cosmeticEntry = {
      type: "custom" as const,
      id: "cosmetic-1",
      parentId: null,
      timestamp: "2026-09-19T16:00:00.000Z",
      customType: "blackhole-pre-compaction-output",
      data: {
        text: "x".repeat(4000),
        sourceEntryId: "src-1",
        compactionEntryId: "c1",
        truncated: true,
      },
    };
    const entries = [
      rawMessage("old", "y".repeat(200)), // ~50 tokens
      cosmeticEntry, // 0 tokens
      rawMessage("new", "x".repeat(200)), // ~50 tokens
    ];
    const result = capSourceEntriesToTokens(entries, 50);
    // cosmeticEntry contributes 0 tokens, so it rides along inside the budget
    // instead of pushing the walk past it; the message after it overflows.
    // A mis-sized cosmetic entry (4000 chars ≈ 1000 tokens) would stop the
    // walk before it and drop the trailing message.
    expect(result.map((e) => e.id)).toEqual(["old", "cosmetic-1"]);
  });
});

/** The observer preamble cap must apply in auto/off mode, not only manual mode. */
describe("observer preamble cap", () => {
  test("caps priorObservations in auto mode via observerPreambleMaxTokens", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 100 });
    fixture.runtime.config.compaction = "auto";
    fixture.runtime.config.observerPreambleMaxTokens = 500;
    fixture.runtime.config.observerChunkMaxTokens = 10_000;

    const observations = Array.from({ length: 20 }, (_, i) => ({
      id: Math.abs(i).toString(16).padStart(12, "0"),
      content: `Observation ${i} ${"x".repeat(200)}`,
      timestamp: "2026-05-02 10:00",
      relevance: "medium" as const,
      sourceEntryIds: ["src-1"],
      tokenCount: 0,
    }));
    fixture.entries.push(rawMessage("src-1", `Source entry ${"y".repeat(100_000)}`));
    fixture.entries.push(
      observationsRecordedEntry("obs-marker", {
        observations,
        coversUpToId: "src-1",
      }),
    );
    // Add a second source entry so there is unobserved content after the marker.
    fixture.entries.push(rawMessage("src-2", `More source ${"z".repeat(100_000)}`));

    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    const input = observerChunkArg();
    // 20 medium observations would exceed the 500-token preamble budget;
    // the auto-mode cap must trim them down.
    expect(input.priorObservations.length).toBeLessThan(observations.length);
    expect(input.priorObservations.length).toBeGreaterThan(0);
  });

  test("defaults to 30% of observerChunkMaxTokens when observerPreambleMaxTokens is 0", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 100 });
    fixture.runtime.config.compaction = "auto";
    fixture.runtime.config.observerPreambleMaxTokens = 0;
    fixture.runtime.config.observerChunkMaxTokens = 4_000; // 30% = 1200 tokens

    const observations = Array.from({ length: 20 }, (_, i) => ({
      id: Math.abs(i).toString(16).padStart(12, "0"),
      content: `Observation ${i} ${"x".repeat(200)}`,
      timestamp: "2026-05-02 10:00",
      relevance: "medium" as const,
      sourceEntryIds: ["src-1"],
      tokenCount: 0,
    }));
    fixture.entries.push(rawMessage("src-1", `Source entry ${"y".repeat(100_000)}`));
    fixture.entries.push(
      observationsRecordedEntry("obs-marker", {
        observations,
        coversUpToId: "src-1",
      }),
    );
    // Add a second source entry so there is unobserved content after the marker.
    fixture.entries.push(rawMessage("src-2", `More source ${"z".repeat(100_000)}`));

    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledTimes(1);
    const input = observerChunkArg();
    // With a 1200-token default budget, 20 medium observations (~63 tokens each)
    // should be capped well below the 20 created.
    expect(input.priorObservations.length).toBeLessThan(observations.length);
    expect(input.priorObservations.length).toBeGreaterThan(0);
  });

  test("caps priorReflections in auto mode via observerPreambleMaxTokens", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 100 });
    fixture.runtime.config.compaction = "auto";
    fixture.runtime.config.observerPreambleMaxTokens = 500;
    fixture.runtime.config.observerChunkMaxTokens = 10_000;

    const reflections = Array.from({ length: 20 }, (_, i) =>
      reflection((100 + i).toString(16).padStart(12, "0"), ["src-1"], {
        content: `Reflection ${i} ${"x".repeat(200)}`,
      }),
    );
    fixture.entries.push(rawMessage("src-1", `Source entry ${"y".repeat(100_000)}`));
    fixture.entries.push(
      reflectionsRecordedEntry("refl-marker", {
        reflections,
        coversUpToId: "src-1",
      }),
    );
    // Add a second source entry so there is unobserved content after the marker.
    fixture.entries.push(rawMessage("src-2", `More source ${"z".repeat(100_000)}`));

    await fixture.run();

    // This fixture has no observation marker, so the stage starts at the top
    // of the branch: the prefix cap covers src-1 first, then the drain picks
    // up src-2 in a second batch. (The old suffix cap jumped straight to
    // src-2 — one call that orphaned src-1 forever.)
    expect(agents.runObserver).toHaveBeenCalledTimes(2);
    const input = observerChunkArg();
    // 20 reflections at ~60 tokens each would exceed the 500-token preamble
    // budget; the preamble cap must trim them down without emptying them.
    expect(input.priorReflections.length).toBeLessThan(reflections.length);
    expect(input.priorReflections.length).toBeGreaterThan(0);
  });

  test("skips observer when chunk fits but full prompt with preamble exceeds context window", async () => {
    const fixture = makePipelineFixture({ observeAfterTokens: 100 });
    fixture.runtime.config.compaction = "auto";
    fixture.runtime.config.observerPreambleMaxTokens = 500;
    fixture.runtime.config.observerChunkMaxTokens = 10_000;
    // Small model window: chunk (~600 tokens) + 8k reserve fits in 9k, but
    // adding the preamble (~500 tokens) and the ~3.8k system prompt does not.
    // The old chunk-only guard would have passed this call through.
    fixture.runtime.resolveModel = async () => ({
      ok: true as const,
      source: "candidate" as const,
      candidateConfig: { provider: "test", id: "model" },
      model: { provider: "test", id: "model", contextWindow: 9_000 },
      apiKey: "test",
    });

    const observations = Array.from({ length: 20 }, (_, i) => ({
      id: Math.abs(i).toString(16).padStart(12, "0"),
      content: `Observation ${i} ${"x".repeat(200)}`,
      timestamp: "2026-05-02 10:00",
      relevance: "medium" as const,
      sourceEntryIds: ["src-1"],
      tokenCount: 0,
    }));
    fixture.entries.push(rawMessage("src-1", `Source entry ${"y".repeat(100_000)}`));
    fixture.entries.push(
      observationsRecordedEntry("obs-marker", {
        observations,
        coversUpToId: "src-1",
      }),
    );
    // Small follow-up chunk: ~600 tokens, well under the window on its own.
    fixture.entries.push(rawMessage("src-2", `More source ${"z".repeat(2400)}`));

    await fixture.run();

    expect(agents.runObserver).not.toHaveBeenCalled();
  });
});

describe("dropper pressure valve", () => {
  function pressureFixture(
    options: {
      observations?: ReturnType<typeof observation>[];
      poolMaxTokens?: number;
    } = {},
  ): PipelineFixture {
    const fixture = makePipelineFixture({
      observeAfterTokens: 1_000_000,
      entries: [
        rawMessage("big-1", "x".repeat(400)),
        observationsRecordedEntry("obs-1", {
          coversUpToId: "big-1",
          observations: options.observations ?? [
            observation("aaaaaaaaaaaa", { tokenCount: 800, sourceEntryIds: ["big-1"] }),
            observation("bbbbbbbbbbbb", { tokenCount: 200, sourceEntryIds: ["big-1"] }),
          ],
        }),
        observationsDroppedEntry("drop-0", {
          coversUpToId: "obs-1",
          observationIds: ["older-observation"],
        }),
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 1_000_000;
    fixture.runtime.config.observationsPoolMaxTokens = options.poolMaxTokens ?? 1_000;
    fixture.runtime.config.dropperPoolFullnessThreshold = 0.1;
    fixture.runtime.config.dropperPressureThreshold = 0.7;
    fixture.runtime.advanceCursor("dropper", "obs-1", "skipped");
    return fixture;
  }

  test("the dropper stage honors the dropperPoolFullness floor over a lower pressure threshold", async () => {
    // Pool is 1,000 / 2,000 tokens (50%): well over the 10% pressure
    // threshold, but under the configured 60% fullness floor.
    const fixture = pressureFixture({ poolMaxTokens: 2_000 });
    fixture.runtime.config.dropperPressureThreshold = 0.1;
    fixture.runtime.config.dropperPoolFullnessThreshold = 0.6;
    agents.runDropper.mockResolvedValue([]);

    await fixture.run();

    expect(agents.runDropper).not.toHaveBeenCalled();
  });

  test("the due-check applies the same fullness floor as the stage", async () => {
    const fixture = pressureFixture({ poolMaxTokens: 2_000 });
    fixture.runtime.config.dropperPressureThreshold = 0.1;
    fixture.runtime.config.dropperPoolFullnessThreshold = 0.6;

    expect(anyStageDue(fixture.entries, fixture.runtime)).toBe(false);

    fixture.runtime.config.dropperPoolFullnessThreshold = 0.4;
    expect(anyStageDue(fixture.entries, fixture.runtime)).toBe(true);
  });

  test("pressure runs over the full live pool when the post-drop delta is empty", async () => {
    const fixture = pressureFixture();
    agents.runDropper.mockResolvedValue(["aaaaaaaaaaaa"]);

    await fixture.run();

    expect(agents.runDropper).toHaveBeenCalledOnce();
    expect(dropperCallArg().observations.map((observation) => observation.id)).toEqual([
      "aaaaaaaaaaaa",
      "bbbbbbbbbbbb",
    ]);
    expect(
      fixture.entries.filter(
        (entry) => entry.customType === "om.observations.dropped" && entry.id !== "drop-0",
      ),
    ).toHaveLength(1);
  });

  test("skips an undersized primary model for an uncapped pressure prompt and uses fallback", async () => {
    const fixture = pressureFixture({
      poolMaxTokens: 5_000,
      observations: [
        observation("aaaaaaaaaaaa", {
          content: "x".repeat(20_000),
          tokenCount: 5_000,
          sourceEntryIds: ["big-1"],
        }),
      ],
    });
    fixture.runtime.config.dropperInputMaxTokens = 1_000;
    fixture.runtime.config.dropperModel = { provider: "test", id: "primary", cooldownHours: 0 };
    fixture.runtime.config.dropperFallbackModels = [{ provider: "test", id: "fallback" }];
    let resolutionCount = 0;
    // Registry models carry their maxTokens (boundedMaxTokens caps generation
    // at it): the fit-check prices input against window minus output, so the
    // fixture states both like production registries do. An omitted maxTokens
    // would reserve the 32k maximum and fit neither window here.
    const resolveModel = vi.fn(async () => ({
      ok: true as const,
      model:
        resolutionCount++ === 0
          ? { provider: "test", id: "primary", contextWindow: 10_000, maxTokens: 2000 }
          : { provider: "test", id: "fallback", contextWindow: 20_000, maxTokens: 4000 },
      apiKey: "test",
    }));
    fixture.runtime.resolveModel = resolveModel;
    agents.runDropper.mockResolvedValue([]);

    await fixture.run();

    expect({
      resolutionCount: resolveModel.mock.calls.length,
      dropperModels: agents.runDropper.mock.calls.map(([input]) => input.model.id),
    }).toEqual({ resolutionCount: 2, dropperModels: ["fallback"] });
  });

  test("does not retry an empty pressure run against the unchanged active pool", async () => {
    const fixture = pressureFixture();
    agents.runDropper.mockResolvedValue([]);

    await fixture.run();
    expect(anyStageDue(fixture.entries, fixture.runtime)).toBe(false);
    await fixture.run();
    await fixture.run();

    expect(agents.runDropper).toHaveBeenCalledOnce();
  });

  function expectPressureRerunWithChangedPool(): void {
    expect(agents.runDropper).toHaveBeenCalledTimes(2);
    expect(dropperCallArg(1).observations.map((observation) => observation.id)).toEqual([
      "aaaaaaaaaaaa",
      "bbbbbbbbbbbb",
      "cccccccccccc",
    ]);
  }

  test("re-enables pressure after the automatic active pool changes", async () => {
    const fixture = pressureFixture();
    agents.runDropper.mockResolvedValue([]);
    await fixture.run();

    fixture.entries.push(
      observationsRecordedEntry("obs-2", {
        coversUpToId: "big-1",
        observations: [observation("cccccccccccc", { tokenCount: 100, sourceEntryIds: ["big-1"] })],
      }),
    );
    expect(anyStageDue(fixture.entries, fixture.runtime)).toBe(true);
    await fixture.run();

    expectPressureRerunWithChangedPool();
  });

  test("re-enables pressure after the manual pending pool changes", async () => {
    clearPendingState("cursor-session");
    const fixture = pressureFixture();
    fixture.runtime.config.compaction = "manual";
    agents.runDropper.mockResolvedValue([]);
    await fixture.run();

    savePendingObservation("cursor-session", {
      coversUpToId: "big-1",
      data: {
        observations: [observation("cccccccccccc", { tokenCount: 100, sourceEntryIds: ["big-1"] })],
      },
    });
    expect(anyStageDue(fixture.entries, fixture.runtime, readPendingState("cursor-session"))).toBe(
      true,
    );
    await fixture.run();

    expectPressureRerunWithChangedPool();
  });

  test("the reflector input includes kept unanchored facts alongside recorded ones", async () => {
    const fixture = makePipelineFixture({
      observeAfterTokens: 100_000,
      entries: [
        rawMessage("big-1", "x".repeat(40_000)),
        observationsRecordedEntry("obs-1", {
          coversUpToId: "big-1",
          observations: [
            observation("aaaaaaaaaaaa", { tokenCount: 25, sourceEntryIds: ["big-1"] }),
          ],
        }),
        {
          type: "custom",
          id: "obs-u1",
          customType: "om.observations.unanchored",
          data: {
            observations: [
              observation("bbbbbbbbbbbb", { tokenCount: 25, sourceEntryIds: ["big-1"] }),
            ],
          },
        },
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    agents.runReflector.mockResolvedValue({ reflections: [] });

    await fixture.run();

    // Kept tail facts must reach the reflector's review set: the delta input
    // reads both keys, while the due-check that launched this run only saw
    // the recorded marker.
    expect(agents.runObserver).not.toHaveBeenCalled();
    expect(agents.runReflector).toHaveBeenCalledTimes(1);
    const input = agents.runReflector.mock.calls[0][0];
    expect(input.observations.map((o: { id: string }) => o.id).sort()).toEqual([
      "aaaaaaaaaaaa",
      "bbbbbbbbbbbb",
    ]);
  });

  test("a pressure dropper run pools kept unanchored facts with recorded ones", async () => {
    const fixture = pressureFixture({
      observations: [observation("aaaaaaaaaaaa", { tokenCount: 800, sourceEntryIds: ["big-1"] })],
    });
    fixture.entries.push({
      type: "custom",
      id: "obs-u1",
      customType: "om.observations.unanchored",
      data: {
        observations: [observation("bbbbbbbbbbbb", { tokenCount: 800, sourceEntryIds: ["big-1"] })],
      },
    });
    agents.runDropper.mockResolvedValue([]);

    await fixture.run();

    // Pool 1600/1000 tokens: pressure sees the whole live pool, and the kept
    // fact is in it — dropping it later is safe (provenance intact).
    expect(agents.runDropper).toHaveBeenCalledTimes(1);
    expect(
      dropperCallArg()
        .observations.map((o) => o.id)
        .sort(),
    ).toEqual(["aaaaaaaaaaaa", "bbbbbbbbbbbb"]);
  });

  test("manual pressure bypasses covered-data gates and records the drop", async () => {
    clearPendingState("cursor-session");
    const fixture = makePipelineFixture({ observeAfterTokens: 1_000_000 });
    fixture.entries.push(rawMessage("raw-1", "x".repeat(400)));
    fixture.runtime.config.compaction = "manual";
    fixture.runtime.config.reflectAfterTokens = 1_000_000;
    fixture.runtime.config.observationsPoolMaxTokens = 1_000;
    fixture.runtime.config.dropperPoolFullnessThreshold = 0.1;
    fixture.runtime.config.dropperPressureThreshold = 0.7;
    savePendingObservation("cursor-session", {
      coversUpToId: "raw-1",
      data: {
        observations: [
          observation("aaaaaaaaaaaa", { tokenCount: 800, sourceEntryIds: ["raw-1"] }),
          observation("bbbbbbbbbbbb", { tokenCount: 200, sourceEntryIds: ["raw-1"] }),
        ],
      },
    });
    savePendingDropped("cursor-session", {
      coversUpToId: "raw-1",
      data: { coversUpToId: "raw-1", observationIds: ["older-observation"] },
    });
    fixture.runtime.advanceCursor("dropper", "raw-1", "skipped");
    agents.runDropper.mockResolvedValue(["aaaaaaaaaaaa"]);

    await fixture.run();

    expect(dropperCallArg().observations.map((observation) => observation.id)).toEqual([
      "aaaaaaaaaaaa",
      "bbbbbbbbbbbb",
    ]);
    expect(readPendingState("cursor-session").dropped?.data).toMatchObject({
      coversUpToId: "raw-1",
      observationIds: ["aaaaaaaaaaaa"],
    });
    await fixture.run();
    expect(agents.runDropper).toHaveBeenCalledOnce();
  });
});

// ── showWorkerNotifications — routine worker progress toasts ────────────────

/** Every info-level toast collected from the fixture's UI notify spy. */
function infoCalls(notify: ReturnType<typeof vi.fn>): unknown[][] {
  return notify.mock.calls.filter(([, level]) => level === "info");
}

describe("showWorkerNotifications", () => {
  function observerFixture(notify: (message: string, level?: string) => void): PipelineFixture {
    const fixture = makePipelineFixture({ observeAfterTokens: 5_000, notify });
    fixture.entries.push(rawMessage("big-1", `BIG-1 ${"y".repeat(40_000)}`));
    return fixture;
  }

  /** Reflector due, observer not due: the reflector toast is the first info. */
  function reflectorFixture(notify: (message: string, level?: string) => void): PipelineFixture {
    const fixture = makePipelineFixture({
      observeAfterTokens: 100_000,
      notify,
      entries: [
        rawMessage("big-1", `BIG-1 ${"y".repeat(40_000)}`),
        observationsRecordedEntry("obs-1", {
          coversUpToId: "big-1",
          observations: [
            observation("aaaaaaaaaaaa", { tokenCount: 25, sourceEntryIds: ["big-1"] }),
          ],
        }),
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    return fixture;
  }

  /** Dropper due via pool pressure; observer and reflector both not due. */
  function dropperFixture(notify: (message: string, level?: string) => void): PipelineFixture {
    const fixture = makePipelineFixture({
      observeAfterTokens: 1_000_000,
      notify,
      entries: [
        rawMessage("big-1", "x".repeat(400)),
        observationsRecordedEntry("obs-1", {
          coversUpToId: "big-1",
          observations: [
            observation("aaaaaaaaaaaa", { tokenCount: 800, sourceEntryIds: ["big-1"] }),
            observation("bbbbbbbbbbbb", { tokenCount: 200, sourceEntryIds: ["big-1"] }),
          ],
        }),
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 1_000_000;
    fixture.runtime.config.observationsPoolMaxTokens = 1_000;
    fixture.runtime.config.dropperPoolFullnessThreshold = 0.1;
    fixture.runtime.config.dropperPressureThreshold = 0.7;
    fixture.runtime.advanceCursor("dropper", "obs-1", "skipped");
    return fixture;
  }

  test("emits the observer progress toast by default", async () => {
    const notify = vi.fn();
    const fixture = observerFixture(notify);

    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledOnce();
    expect(infoCalls(notify).map(([message]) => message)).toEqual([
      expect.stringContaining("Observational memory: observer running on ~"),
    ]);
  });

  test("suppresses the observer progress toast when disabled, without skipping the worker", async () => {
    const notify = vi.fn();
    const fixture = observerFixture(notify);
    fixture.runtime.config.showWorkerNotifications = false;

    await fixture.run();

    expect(agents.runObserver).toHaveBeenCalledOnce();
    expect(infoCalls(notify)).toEqual([]);
  });

  test("keeps warning-level worker notices visible when disabled", async () => {
    const notify = vi.fn();
    const fixture = observerFixture(notify);
    fixture.runtime.config.showWorkerNotifications = false;
    agents.runObserver.mockResolvedValue({
      observations: [],
      emptyReason: { kind: "all_rejected" as const, count: 2 },
    });

    await fixture.run();

    expect(notify).toHaveBeenCalledWith(
      "Observational memory: no observations — 2 observation(s) rejected for invalid sourceEntryIds",
      "warning",
    );
  });

  test("emits the reflector progress toast by default", async () => {
    const notify = vi.fn();
    const fixture = reflectorFixture(notify);
    agents.runReflector.mockResolvedValue({ reflections: [] });

    await fixture.run();

    expect(agents.runObserver).not.toHaveBeenCalled();
    expect(agents.runReflector).toHaveBeenCalledOnce();
    expect(infoCalls(notify).map(([message]) => message)).toEqual([
      expect.stringContaining("Observational memory: reflector running (~"),
    ]);
  });

  test("suppresses the reflector progress toast when disabled", async () => {
    const notify = vi.fn();
    const fixture = reflectorFixture(notify);
    fixture.runtime.config.showWorkerNotifications = false;
    agents.runReflector.mockResolvedValue({ reflections: [] });

    await fixture.run();

    expect(agents.runReflector).toHaveBeenCalledOnce();
    expect(infoCalls(notify)).toEqual([]);
  });

  test("emits the dropper progress toast by default", async () => {
    const notify = vi.fn();
    const fixture = dropperFixture(notify);
    agents.runDropper.mockResolvedValue([]);

    await fixture.run();

    expect(agents.runObserver).not.toHaveBeenCalled();
    expect(agents.runReflector).not.toHaveBeenCalled();
    expect(agents.runDropper).toHaveBeenCalledOnce();
    expect(infoCalls(notify).map(([message]) => message)).toEqual([
      expect.stringContaining("Observational memory: dropper running (~"),
    ]);
  });

  test("suppresses the dropper progress toast when disabled", async () => {
    const notify = vi.fn();
    const fixture = dropperFixture(notify);
    fixture.runtime.config.showWorkerNotifications = false;
    agents.runDropper.mockResolvedValue([]);

    await fixture.run();

    expect(agents.runDropper).toHaveBeenCalledOnce();
    expect(infoCalls(notify)).toEqual([]);
  });
});

describe("reflection timestamp preamble", () => {
  test.each([true, false])("observer honors timestamps=%s", async (enabled) => {
    const fixture = makePipelineFixture({ observeAfterTokens: 100 });
    fixture.runtime.config.reflectionTimestamps = enabled;
    fixture.runtime.config.reflectionSupersedes = false;
    fixture.entries.push(rawMessage("src-1", `Source ${"y".repeat(10000)}`));
    fixture.entries.push(
      reflectionsRecordedEntry("ref-marker", {
        reflections: [
          reflection("aaaaaaaaaaaa", ["bbbbbbbbbbbb"], {
            content: "C",
            timestamp: "2026-10-03 14:05",
          }),
        ],
        coversUpToId: "src-1",
      }),
    );
    fixture.entries.push(rawMessage("src-2", `More ${"z".repeat(10000)}`));
    await fixture.run();
    expect(observerChunkArg().priorReflections).toContain(
      enabled ? "[aaaaaaaaaaaa] 2026-10-03 14:05 C" : "[aaaaaaaaaaaa] C",
    );
  });
});

describe("superseded reflections in pipeline", () => {
  test.each([true, false])("dropper retains old support with supersedes=%s", async (enabled) => {
    const first = reflection("aaaaaaaaaaaa", ["cccccccccccc"], {
      content: "tests failing",
      timestamp: "2026-10-03 10:00",
    });
    const second = reflection("bbbbbbbbbbbb", ["dddddddddddd"], {
      content: "tests pass",
      timestamp: "2026-10-03 14:20",
      supersedes: [first.id],
    });
    const fixture = makePipelineFixture({
      observeAfterTokens: 100000,
      entries: [
        rawMessage("source-1", "x".repeat(1000)),
        observationsRecordedEntry("obs1", {
          observations: [observation("cccccccccccc")],
          coversUpToId: "source-1",
        }),
        reflectionsRecordedEntry("ref1", { reflections: [first], coversUpToId: "source-1" }),
        rawMessage("source-2", "y".repeat(1000)),
        observationsRecordedEntry("obs2", {
          observations: [observation("dddddddddddd")],
          coversUpToId: "source-2",
        }),
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    fixture.runtime.config.reflectionTimestamps = true;
    fixture.runtime.config.reflectionSupersedes = enabled;
    fixture.runtime.config.dropperPoolFullnessThreshold = 0;
    agents.runReflector.mockResolvedValue({ reflections: [second] });
    await fixture.run();
    const input = dropperCallArg();
    const { reflectionSupportCounts } = await import("../om/agents/dropper/coverage.js");
    expect({
      ids: input.reflections.map((r) => r.id),
      coverage: reflectionSupportCounts(input.reflections).get("cccccccccccc"),
    }).toEqual({ ids: [first.id, second.id], coverage: 1 });
  });
});

describe("reflector annotation settings snapshot", () => {
  test("keeps dispatch aligned with priced rendering across settings reload", async () => {
    const fixture = makePipelineFixture({
      observeAfterTokens: 100000,
      entries: [
        rawMessage("source", "x".repeat(1000)),
        observationsRecordedEntry("obs", {
          observations: [observation("cccccccccccc")],
          coversUpToId: "source",
        }),
      ],
    });
    fixture.runtime.config.reflectAfterTokens = 100;
    fixture.runtime.config.reflectionTimestamps = false;
    fixture.runtime.config.reflectionSupersedes = false;
    const resolve = fixture.runtime.resolveModel.bind(fixture.runtime);
    fixture.runtime.resolveModel = async (...args) => {
      const resolved = await resolve(...args);
      fixture.runtime.config.reflectionTimestamps = true;
      fixture.runtime.config.reflectionSupersedes = true;
      return resolved;
    };
    await fixture.run();
    const input = agents.runReflector.mock.calls[0]?.[0];
    if (!input) throw new Error("reflector was not dispatched");
    expect({
      timestamps: input.timestampsEnabled,
      supersedes: input.supersedesEnabled,
      line: input.renderReflection(
        reflection("aaaaaaaaaaaa", ["cccccccccccc"], {
          content: "C",
          timestamp: "2026-10-03 14:05",
          supersedes: ["bbbbbbbbbbbb"],
        }),
      ),
    }).toEqual({ timestamps: false, supersedes: false, line: "[aaaaaaaaaaaa] C" });
  });
});

describe("unobserved original-history continuity", () => {
  test.each([false, true])(
    "no coverage replays original backlog across repeated compactions (stale cursor %s)",
    async (stale) => {
      const fixture = makePipelineFixture({
        observeAfterTokens: 1,
        entries: [
          smallSource("m1"),
          compactionEntry("c1", { firstKeptEntryId: "m2" }),
          smallSource("m2"),
          compactionEntry("c2", { firstKeptEntryId: "m3" }),
          smallSource("m3"),
        ],
      });
      fixture.runtime.config.tailBehavior = "unobserved";
      if (stale) fixture.runtime.advanceCursor("observer", "missing", "recorded");
      await fixture.run();
      expect(observerChunkArg().allowedSourceEntryIds).toEqual(["m1", "m2", "m3"]);
    },
  );
  test("restart preserves backlog before compaction without recording coverage", async () => {
    const entries = [
      smallSource("m1"),
      compactionEntry("c1", { firstKeptEntryId: "m2" }),
      smallSource("m2"),
    ];
    const first = makePipelineFixture({ observeAfterTokens: 5000, entries });
    first.runtime.config.tailBehavior = "unobserved";
    await first.run();
    first.runtime.saveCursorsToPending("cursor-session");
    const restored = makePipelineFixture({ observeAfterTokens: 1, entries });
    restored.runtime.config.tailBehavior = "unobserved";
    restored.runtime.loadCursorsFromPending("cursor-session");
    await restored.run();
    expect(observerChunkArg().allowedSourceEntryIds).toEqual(["m1", "m2"]);
  });
});

test("persisted preservation intent survives mode change and missing cursor", async () => {
  const fixture = makePipelineFixture({
    observeAfterTokens: 1,
    entries: [
      smallSource("m1"),
      compactionEntry("c1", {
        firstKeptEntryId: "m2",
        details: { "om.preserveSourceHistory": true },
      }),
      smallSource("m2"),
    ],
  });
  fixture.runtime.config.tailBehavior = "minimal";
  await fixture.run();
  expect(observerChunkArg().allowedSourceEntryIds).toEqual(["m1", "m2"]);
});

test("in-flight observation completes only its snapshot; compaction cannot skip later originals", async () => {
  const fixture = makePipelineFixture({ observeAfterTokens: 1, entries: [smallSource("m1")] });
  fixture.runtime.config.tailBehavior = "unobserved";
  let release: ((value: unknown) => void) | undefined;
  let entered: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  agents.runObserver.mockImplementationOnce(() => {
    entered?.();
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  const running = fixture.run();
  try {
    await started;
    fixture.entries.push(
      smallSource("m2"),
      compactionEntry("c1", {
        firstKeptEntryId: "m2",
        details: { "om.preserveSourceHistory": true },
      }),
    );
  } finally {
    release?.({
      observations: [],
      emptyReason: { kind: "no_new_content" },
      coverageComplete: true,
    });
    await running;
  }
  await fixture.run();
  expect(agents.runObserver.mock.calls.map(([input]) => input.allowedSourceEntryIds)).toEqual([
    ["m1"],
    ["m2"],
  ]);
});

test("preserving observer rejects coverage anchored to compaction metadata", async () => {
  const fixture = makePipelineFixture({
    observeAfterTokens: 1,
    entries: [
      smallSource("m1"),
      compactionEntry("c1", { firstKeptEntryId: "m2" }),
      smallSource("m2"),
      observationsRecordedEntry("om1", {
        coversUpToId: "c1",
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["m1"] })],
      }),
    ],
  });
  fixture.runtime.config.tailBehavior = "unobserved";
  await fixture.run();
  expect(observerChunkArg().allowedSourceEntryIds).toEqual(["m1", "m2"]);
});

test("preserving observer trigger counts backlog before an inherited compaction cursor", () => {
  const fixture = makePipelineFixture({
    observeAfterTokens: 1000,
    entries: [
      rawMessage("m1", "x".repeat(10000)),
      compactionEntry("c1", { firstKeptEntryId: "m2" }),
      smallSource("m2"),
    ],
  });
  fixture.runtime.config.tailBehavior = "unobserved";
  fixture.runtime.advanceCursor("observer", "c1", "not_due");
  expect(anyStageDue(fixture.entries, fixture.runtime)).toBe(true);
});

test("preserving observer does not skip an earlier hole before a disconnected batch", async () => {
  const fixture = makePipelineFixture({
    observeAfterTokens: 1,
    entries: [
      smallSource("m1"),
      smallSource("m2"),
      smallSource("m3"),
      observationsRecordedEntry("om1", {
        coversUpToId: "m2",
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["m2"] })],
      }),
    ],
  });
  fixture.runtime.config.tailBehavior = "unobserved";
  await fixture.run();
  expect(observerChunkArg().allowedSourceEntryIds).toEqual(["m1", "m2", "m3"]);
});

test("preserving observer starts after later recorded coverage than a stale source cursor", async () => {
  const fixture = makePipelineFixture({
    observeAfterTokens: 1,
    entries: [
      smallSource("m1"),
      smallSource("m2"),
      observationsRecordedEntry("om1", {
        coversUpToId: "m2",
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["m1", "m2"] })],
      }),
      smallSource("m3"),
    ],
  });
  fixture.runtime.config.contextPressureFallback = "vcc";
  fixture.runtime.advanceCursor("observer", "m1", "recorded");

  await fixture.run();

  expect(observerChunkArg().allowedSourceEntryIds).toEqual(["m3"]);
});

test("pressure setting replays original sources after compaction", async () => {
  const fixture = makePipelineFixture({
    observeAfterTokens: 1,
    entries: [
      smallSource("m1"),
      compactionEntry("c1", {
        firstKeptEntryId: "m2",
        details: { "om.preserveSourceHistory": true },
      }),
      smallSource("m2"),
    ],
  });
  fixture.runtime.config.tailBehavior = "minimal";
  fixture.runtime.config.contextPressureFallback = "vcc";

  await fixture.run();

  expect(observerChunkArg().allowedSourceEntryIds).toEqual(["m1", "m2"]);
});
