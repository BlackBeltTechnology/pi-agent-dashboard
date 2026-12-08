// Forked from pi-blackhole v0.5.20 tests/blackhole-command.test.ts (MIT, © 2026 k0valik).
/**
 * Tests for the /context compact command — compaction trigger, follow-up prompt, manual-mode pending flush.
 * (om-off/om-on/cleanup moved to /context memory: memory-command.test.ts; configure/settings/changelog and the
 * eligibility probe were dropped with their modules, design B2/B6.)
 */

import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { testRoot } = vi.hoisted(() => {
  // Use require() to avoid import-hoisting issues with vi.mock
  const { join } = require("node:path");
  const { tmpdir } = require("node:os");
  return {
    testRoot: join(tmpdir(), `pi-blackhole-cmd-test-${process.pid}-${Date.now()}`),
  };
});

// Mock the pi SDK before importing our module
vi.mock("@earendil-works/pi-coding-agent", () => ({
  getAgentDir: () => join(testRoot, "agent"),
}));

import { registerPiVccCommand } from "../commands/pi-vcc.js";

function createMockEnvironment() {
  const compactCalls: Array<{
    customInstructions: string;
    onComplete: () => void;
    onError: (err: Error) => void;
  }> = [];
  const appendEntryCalls: Array<{ customType: string; data: unknown }> = [];
  const notifyCalls: Array<{ msg: string; level: string }> = [];

  const pi = {
    registerCommand: vi.fn(
      (
        name: string,
        def: {
          handler: (args: unknown, ctx: unknown) => Promise<void>;
          getArgumentCompletions?: (prefix: string) => Array<{ value: string }>;
        },
      ) => {
        handlerMap.set(name, def.handler as any);
        if (def.getArgumentCompletions) {
          completionMap.set(name, def.getArgumentCompletions as any);
        }
      },
    ),
    appendEntry: vi.fn((customType: string, data: unknown) => {
      appendEntryCalls.push({ customType, data });
    }),
  };

  const handlerMap = new Map<string, (args: unknown, ctx: unknown) => Promise<void>>();
  const completionMap = new Map<string, (prefix: string) => Array<{ value: string }>>();

  const runtime: any = {
    ensureConfig: vi.fn(),
    resetInfoGate: vi.fn(),
    resetNoticeGate: vi.fn(),
    flushNoticeSummary: vi.fn(),
    tryEmitInfo: vi.fn((hasUI: boolean, ui: any, msg: string) => {
      if (!hasUI || !ui) return;
      try {
        ui.notify(msg, "info");
      } catch {
        /* stale ctx */
      }
    }),
    config: {
      memory: true,
      noAutoCompact: false,
    },
    compactionStats: null,
  };

  function makeHandlerArgs(overrides: Record<string, unknown> = {}) {
    const base = {
      cwd: testRoot,
      sessionManager: {
        getBranch: vi.fn(() => []),
        getSessionId: vi.fn(() => "test-session"),
      },
      compact: vi.fn(
        (opts: {
          customInstructions?: string;
          onComplete?: () => void;
          onError?: (err: Error) => void;
        }) => {
          compactCalls.push({
            customInstructions: opts.customInstructions ?? "",
            onComplete: opts.onComplete ?? (() => {}),
            onError: opts.onError ?? (() => {}),
          });
        },
      ),
      ui: {
        notify: vi.fn((msg: string, level: string) => {
          notifyCalls.push({ msg, level });
        }),
        custom: vi.fn(),
      },
      ...overrides,
    };
    return base as any;
  }

  return {
    pi,
    runtime,
    handlerMap,
    completionMap,
    makeHandlerArgs,
    compactCalls,
    appendEntryCalls,
    notifyCalls,
  };
}

describe("/context compact command", () => {
  beforeEach(() => {
    mkdirSync(join(testRoot, "agent", "pi-blackhole"), { recursive: true });
  });

  afterEach(() => {
    rmSync(testRoot, { recursive: true, force: true });
  });

  it("registers the /context compact subcommand", () => {
    const { pi, runtime } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);
    expect(pi.registerCommand).toHaveBeenCalledWith(
      "context compact",
      expect.objectContaining({
        description: expect.stringContaining("Manual compact"),
      }),
    );
  });

  it("calls ctx.compact with PI_VCC_COMPACT_INSTRUCTION", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    expect(ctx.compact).toHaveBeenCalledTimes(1);
    const call = ctx.compact.mock.calls[0][0];
    expect(call.customInstructions).toBe("__pi_vcc__");
  });

  it("sends onComplete notification with stats when available", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls } = createMockEnvironment();
    runtime.compactionStats = { summarized: 42, kept: 10, keptTokensEst: 5000 };
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    const call = ctx.compact.mock.calls[0][0];
    call.onComplete();

    expect(notifyCalls[notifyCalls.length - 1].msg).toContain("42 source entries");
    expect(notifyCalls[notifyCalls.length - 1].msg).toContain("5.0k tok");
  });

  it("sends onComplete fallback notification without stats", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    const call = ctx.compact.mock.calls[0][0];
    call.onComplete();

    expect(notifyCalls[notifyCalls.length - 1].msg).toContain("Compacted with blackhole");
  });

  it("adds no toast when a compaction is cancelled", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    const call = ctx.compact.mock.calls[0][0];
    const before = notifyCalls.length;
    call.onError(new Error("Compaction cancelled"));

    // Our own-cut guard already named the specific reason
    // (before-compact.ts REASON_MESSAGES) before returning { cancel: true }, and
    // Pi renders "Compaction cancelled" itself for manual aborts. A second,
    // vaguer "Nothing to compact" toast on top of that is pure noise.
    expect(notifyCalls.length).toBe(before);
  });

  it("handles onError for general failure", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    const call = ctx.compact.mock.calls[0][0];
    call.onError(new Error("Model API error"));

    expect(notifyCalls[notifyCalls.length - 1].level).toBe("error");
    expect(notifyCalls[notifyCalls.length - 1].msg).toContain("Compaction failed: Model API error");
  });

  it("flush pending entries when noAutoCompact is active and pending data exists", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls } = createMockEnvironment();
    runtime.config.compaction = "manual";
    registerPiVccCommand(pi as any, runtime as any);

    // Write a pending state file — name pattern is <sessionId>-pending.json
    const pendingDir = join(testRoot, "agent", "pi-blackhole");
    const pendingFile = join(pendingDir, "test-session-pending.json");
    writeFileSync(
      pendingFile,
      JSON.stringify({
        // isPendingOMState checks for .observation/.reflection with coversUpToId
        observation: {
          coversUpToId: "raw-1",
          data: { observations: [{ id: "aaaaaaaaaaaa", content: "test obs" }] },
        },
        reflection: {
          coversUpToId: "raw-1",
          data: {
            reflections: [
              {
                id: "eeeeeeeeeeee",
                content: "test ref",
                supportingObservationIds: ["aaaaaaaaaaaa"],
              },
            ],
          },
        },
        observationBatches: [
          {
            data: {
              observations: [{ id: "aaaaaaaaaaaa", content: "test obs" }],
              coversUpToId: "raw-1",
            },
          },
        ],
        reflectionBatches: [
          {
            data: {
              reflections: [
                {
                  id: "eeeeeeeeeeee",
                  content: "test ref",
                  supportingObservationIds: ["aaaaaaaaaaaa"],
                },
              ],
              coversUpToId: "raw-1",
            },
          },
        ],
      }),
    );

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    expect(notifyCalls[0].msg).toContain("pending entries flushed");
    expect(existsSync(pendingFile)).toBe(false); // cleared after flush
    // Should call compact after flush
    expect(ctx.compact).toHaveBeenCalledTimes(1);
  });

  it("flushes pending unanchored batches under their own key, never as recorded", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls, appendEntryCalls } =
      createMockEnvironment();
    runtime.config.compaction = "manual";
    registerPiVccCommand(pi as any, runtime as any);

    const pendingDir = join(testRoot, "agent", "pi-blackhole");
    const pendingFile = join(pendingDir, "test-session-pending.json");
    const keptData = {
      observations: [
        {
          id: "aaaaaaaaaaaa",
          content: "kept tail fact",
          timestamp: "2026-05-02 10:00",
          relevance: "medium",
          sourceEntryIds: ["s2"],
          tokenCount: 4,
        },
      ],
    };
    writeFileSync(pendingFile, JSON.stringify({ unanchoredBatches: [{ data: keptData }] }));

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    // Kept facts flush as coverage-inert entries: flushing them as recorded
    // would advance coverage markers over entries never proven.
    expect(appendEntryCalls).toEqual([
      { customType: "om.observations.unanchored", data: keptData },
    ]);
    expect(notifyCalls[0].msg).toContain("pending entries flushed");
    expect(existsSync(pendingFile)).toBe(false); // cleared after flush
    expect(ctx.compact).toHaveBeenCalledTimes(1);
  });

  it("flushes empty coverage and fact batches in their recorded delivery order", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, appendEntryCalls } = createMockEnvironment();
    runtime.config.compaction = "manual";
    registerPiVccCommand(pi as any, runtime as any);

    const pendingFile = join(testRoot, "agent", "pi-blackhole", "test-session-pending.json");
    const emptyCoverage = { coversFromId: "s0", coversUpToId: "s0" };
    const recorded = {
      observations: [
        {
          id: "aaaaaaaaaaaa",
          content: "fact from the next range",
          timestamp: "2026-05-02 10:00",
          relevance: "medium",
          sourceEntryIds: ["s1"],
          tokenCount: 6,
        },
      ],
      coversFromId: "s1",
      coversUpToId: "s1",
    };
    writeFileSync(
      pendingFile,
      JSON.stringify({
        observation: { coversUpToId: "s1", data: recorded },
        observationBatches: [
          {
            coversUpToId: "s0",
            data: emptyCoverage,
            customType: "om.observations.coverage",
          },
          { coversUpToId: "s1", data: recorded },
        ],
      }),
    );

    const handler = handlerMap.get("context compact");
    if (!handler) throw new Error("context compact command was not registered");
    await handler("", makeHandlerArgs());

    expect(appendEntryCalls).toEqual([
      { customType: "om.observations.coverage", data: emptyCoverage },
      { customType: "om.observations.recorded", data: recorded },
    ]);
  });
});

function _writePendingState(): string {
  const pendingFile = join(testRoot, "agent", "pi-blackhole", "test-session-pending.json");
  writeFileSync(
    pendingFile,
    JSON.stringify({
      observationBatches: [
        {
          data: { observations: [{ id: "aaaaaaaaaaaa", content: "test obs" }] },
          coversUpToId: "raw-1",
        },
      ],
      reflectionBatches: [
        {
          data: {
            reflections: [
              {
                id: "eeeeeeeeeeee",
                content: "test ref",
                supportingObservationIds: ["aaaaaaaaaaaa"],
              },
            ],
          },
          coversUpToId: "raw-1",
        },
      ],
    }),
  );
  return pendingFile;
}

describe("/context compact host refusals", () => {
  beforeEach(() => {
    mkdirSync(join(testRoot, "agent", "pi-blackhole"), { recursive: true });
  });

  afterEach(() => {
    rmSync(testRoot, { recursive: true, force: true });
  });

  it("loads config before the manual path reads it", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    expect(runtime.ensureConfig).toHaveBeenCalledWith(ctx.cwd, expect.any(Function));
  });

  it("treats a nothing-to-compact refusal as information, not a failure", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    const call = ctx.compact.mock.calls[0][0];
    call.onError(new Error("Nothing to compact (session too small)"));

    const last = notifyCalls[notifyCalls.length - 1];
    expect(last.level).toBe("info");
    expect(last.msg).toContain("nothing to compact");
    expect(last.msg).not.toContain("Compaction failed:");
  });

  it("reports an already-compacted refusal from the host as information", async () => {
    const { pi, runtime, handlerMap, makeHandlerArgs, notifyCalls } = createMockEnvironment();
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    const call = ctx.compact.mock.calls[0][0];
    call.onError(new Error("Already compacted"));

    const last = notifyCalls[notifyCalls.length - 1];
    expect(last.level).toBe("info");
    expect(last.msg).toContain("already compacted");
  });
});

// ── Feature 1: Follow-up prompt after compaction ────────────────────────────

describe("/context compact follow-up prompt", () => {
  beforeEach(() => {
    mkdirSync(join(testRoot, "agent", "pi-blackhole"), { recursive: true });
  });

  afterEach(() => {
    rmSync(testRoot, { recursive: true, force: true });
  });

  it("extracts follow-up text from /context compact <args> and sends it after compaction", async () => {
    const sendUserMessageCalls: Array<{ content: string }> = [];
    const { pi, runtime, handlerMap, makeHandlerArgs } = createMockEnvironment();
    (pi as any).sendUserMessage = vi.fn((content: string) => {
      sendUserMessageCalls.push({ content });
    });
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("fix the auth bug", ctx);

    expect(ctx.compact).toHaveBeenCalledTimes(1);
    const call = ctx.compact.mock.calls[0][0];
    expect(call.customInstructions).toBe("__pi_vcc__");
    // Simulate compaction completion — follow-up should fire
    call.onComplete();
    expect(sendUserMessageCalls).toHaveLength(1);
    expect(sendUserMessageCalls[0].content).toBe("fix the auth bug");
  });

  it("no args → no follow-up prompt sent", async () => {
    const sendUserMessageCalls: Array<{ content: string }> = [];
    const { pi, runtime, handlerMap, makeHandlerArgs } = createMockEnvironment();
    (pi as any).sendUserMessage = vi.fn((content: string) => {
      sendUserMessageCalls.push({ content });
    });
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("", ctx);

    expect(ctx.compact).toHaveBeenCalledTimes(1);
    const call = ctx.compact.mock.calls[0][0];
    call.onComplete();
    expect(sendUserMessageCalls).toHaveLength(0);
  });

  it("fires follow-up via sendUserMessage after compaction completes", async () => {
    const sendUserMessageCalls: Array<{ content: string }> = [];
    const { pi, runtime, handlerMap, makeHandlerArgs } = createMockEnvironment();
    (pi as any).sendUserMessage = vi.fn((content: string) => {
      sendUserMessageCalls.push({ content });
    });
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("continue the refactor", ctx);

    const call = ctx.compact.mock.calls[0][0];
    // Simulate compaction completion
    call.onComplete();

    // The follow-up should be sent as a user message
    expect(sendUserMessageCalls).toHaveLength(1);
    expect(sendUserMessageCalls[0].content).toBe("continue the refactor");
  });

  it("does not fire follow-up when compaction fails", async () => {
    const sendUserMessageCalls: Array<{ content: string }> = [];
    const { pi, runtime, handlerMap, makeHandlerArgs } = createMockEnvironment();
    (pi as any).sendUserMessage = vi.fn((content: string) => {
      sendUserMessageCalls.push({ content });
    });
    registerPiVccCommand(pi as any, runtime as any);

    const ctx = makeHandlerArgs();
    await handlerMap.get("context compact")!("continue", ctx);

    const call = ctx.compact.mock.calls[0][0];
    // Simulate compaction failure
    call.onError(new Error("context overflow"));

    expect(sendUserMessageCalls).toHaveLength(0);
  });
});
