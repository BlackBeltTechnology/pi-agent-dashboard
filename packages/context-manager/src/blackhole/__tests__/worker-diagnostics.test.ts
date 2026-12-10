// Forked from pi-blackhole v0.5.20 tests/worker-diagnostics.test.ts (MIT, © 2026 k0valik).
/**
 * Entry-level worker diagnostics (#200).
 *
 * Each OM memory entry records the exact model identity, thinking level and
 * aggregated provider usage that produced it. The metadata lives on the entry
 * `data` payload only: ledger folds and worker renderers read content fields,
 * so it can never reach an observer/reflector/dropper prompt.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const testDir = join(tmpdir(), `pi-blackhole-worker-diagnostics-${process.pid}-${Date.now()}`);

vi.mock("@earendil-works/pi-coding-agent", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, getAgentDir: () => testDir };
});

const runObserverSpy = vi.hoisted(() => vi.fn());
const runReflectorSpy = vi.hoisted(() => vi.fn());
const runDropperSpy = vi.hoisted(() => vi.fn());

vi.mock("../om/agents/observer/agent.js", () => ({
  runObserver: runObserverSpy,
}));
vi.mock("../om/agents/reflector/agent.js", () => ({
  runReflector: runReflectorSpy,
}));
vi.mock("../om/agents/dropper/agent.js", () => ({
  runDropper: runDropperSpy,
}));

import {
  type ConsolidationCtx,
  runDropperStage,
  runObserverStage,
  runReflectorStage,
} from "../om/consolidation.js";
import {
  DEBUG_LOG_RELATIVE_PATH,
  flushDebugLog,
  withDebugLogContext,
} from "../om/debug-log.js";
import {
  buildObservationsDroppedData,
  buildObservationsRecordedData,
  buildObservationsUnanchoredData,
  buildReflectionsRecordedData,
  isObservationsDroppedData,
  isObservationsRecordedData,
  isObservationsRecordedEntry,
  isObservationsUnanchoredData,
  isReflectionsRecordedData,
  isWorkerUsage,
  OM_OBSERVATIONS_DROPPED,
  OM_OBSERVATIONS_RECORDED,
  OM_REFLECTIONS_RECORDED,
  type WorkerUsage,
} from "../om/ledger/index.js";
import { Runtime } from "../om/runtime.js";
import type { WorkerCallUsage } from "../om/worker-usage.js";
import {
  observation,
  observationsRecordedEntry,
  rawMessage,
  reflection,
  type TestEntry,
} from "./fixtures/session.js";

const usage: WorkerUsage = {
  calls: 2,
  failedCalls: 1,
  durationMs: 500,
  input: 30,
  output: 12,
  cacheRead: 4,
  cacheWrite: 2,
  modelsTried: ["diag-provider/diag-model"],
};

const callUsage: WorkerCallUsage = {
  input: 11,
  output: 7,
  cacheRead: 3,
  cacheWrite: 2,
  durationMs: 987_654_321,
  failed: false,
};

function resolvedModel(provider = "diag-provider", id = "diag-model"): any {
  return {
    ok: true,
    source: "session",
    model: { provider, id, contextWindow: 100_000 },
    apiKey: "test-key",
  };
}

function ctxWith(entries: TestEntry[]): ConsolidationCtx {
  return {
    cwd: "/tmp",
    hasUI: false,
    ui: undefined,
    model: undefined,
    modelRegistry: {
      find: () => undefined,
      getApiKeyAndHeaders: async () => ({ ok: false }),
    },
    sessionManager: {
      getBranch: () => entries,
      getSessionId: () => "test-session",
    },
  } as unknown as ConsolidationCtx;
}

function makeRuntime(): Runtime {
  const runtime = new Runtime();
  runtime.config.memory = true;
  runtime.config.observeAfterTokens = 1;
  runtime.config.reflectAfterTokens = 100;
  runtime.config.sessionFallback = false;
  return runtime;
}

function debugEvents(): Array<{ event: string; data: Record<string, unknown> }> {
  const path = join(testDir, DEBUG_LOG_RELATIVE_PATH);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf-8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { event: string; data: Record<string, unknown> });
}

beforeEach(() => {
  rmSync(join(testDir, "pi-blackhole"), { recursive: true, force: true });
  runObserverSpy.mockReset();
  runReflectorSpy.mockReset();
  runDropperSpy.mockReset();
});

afterAll(() => {
  rmSync(testDir, { recursive: true, force: true });
});

describe("ledger entry diagnostics", () => {
  it("records diagnostics on observations.recorded data", () => {
    const data = buildObservationsRecordedData([observation("aaaaaaaaaaaa")], "raw-1", "raw-0", {
      model: "diag-provider/diag-model",
      thinking: "high",
      usage,
    });
    if (!data) throw new Error("expected recorded data");

    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.thinking).toBe("high");
    expect(data.usage).toEqual(usage);
    expect(isObservationsRecordedData(data)).toBe(true);
  });

  it("records diagnostics on reflections.recorded data", () => {
    const data = buildReflectionsRecordedData(
      [reflection("bbbbbbbbbbbb", ["aaaaaaaaaaaa"])],
      "raw-1",
      { model: "diag-provider/diag-model", thinking: "medium", usage },
    );
    if (!data) throw new Error("expected recorded data");

    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.thinking).toBe("medium");
    expect(data.usage).toEqual(usage);
    expect(isReflectionsRecordedData(data)).toBe(true);
  });

  it("records diagnostics on observations.dropped data", () => {
    const data = buildObservationsDroppedData(["aaaaaaaaaaaa"], "raw-1", {
      model: "diag-provider/diag-model",
      thinking: "low",
      usage,
    });
    if (!data) throw new Error("expected dropped data");

    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.thinking).toBe("low");
    expect(data.usage).toEqual(usage);
    expect(isObservationsDroppedData(data)).toBe(true);
  });

  it("records diagnostics on observations.unanchored data", () => {
    const data = buildObservationsUnanchoredData([observation("aaaaaaaaaaaa")], {
      model: "diag-provider/diag-model",
      thinking: "low",
      usage,
    });
    if (!data) throw new Error("expected unanchored data");

    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.thinking).toBe("low");
    expect(data.usage).toEqual(usage);
    expect(isObservationsUnanchoredData(data)).toBe(true);
  });

  it("keeps a valid record when its diagnostics are malformed", () => {
    const data = {
      observations: [observation("aaaaaaaaaaaa")],
      coversUpToId: "raw-1",
      model: 42,
      thinking: [],
      usage: { calls: "many" },
    };

    expect(isObservationsRecordedData(data)).toBe(true);
    expect(
      isObservationsRecordedEntry({
        type: "custom",
        id: "entry-1",
        customType: OM_OBSERVATIONS_RECORDED,
        data,
      }),
    ).toBe(true);
  });

  it("validates a complete usage snapshot", () => {
    expect(isWorkerUsage(usage)).toBe(true);
  });

  it.each([
    ["negative calls", { ...usage, calls: -1 }],
    ["non-finite duration", { ...usage, durationMs: Number.POSITIVE_INFINITY }],
    ["non-array modelsTried", { ...usage, modelsTried: "one" }],
    ["empty model name", { ...usage, modelsTried: [""] }],
  ])("rejects a usage snapshot with %s", (_label, candidate) => {
    expect(isWorkerUsage(candidate)).toBe(false);
  });
});

describe("stage entry attribution", () => {
  it("attaches the producing model, thinking and usage to an observation entry", async () => {
    runObserverSpy.mockImplementation(async (args: any) => {
      args.onUsage?.(callUsage);
      return {
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["raw-1"] })],
      };
    });
    const entries = [rawMessage("raw-1", "x".repeat(2000))];
    const runtime = makeRuntime();
    const generation = runtime.captureGeneration("test-session");
    const appendEntry = vi.fn();

    await withDebugLogContext({ enabled: true }, () =>
      runObserverStage({ appendEntry } as any, runtime, ctxWith(entries), generation, async () =>
        resolvedModel(),
      ),
    );

    const appended = appendEntry.mock.calls[0];
    if (!appended) throw new Error("observer did not append an entry");
    const [customType, data] = appended as [string, Record<string, unknown>];
    expect(customType).toBe(OM_OBSERVATIONS_RECORDED);
    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.thinking).toBe("low");
    expect(data.usage).toEqual({
      calls: 1,
      failedCalls: 0,
      durationMs: 987_654_321,
      input: 11,
      output: 7,
      cacheRead: 3,
      cacheWrite: 2,
      modelsTried: ["diag-provider/diag-model"],
    });

    const workerArgs = runObserverSpy.mock.calls[0]?.[0];
    expect(JSON.stringify(workerArgs)).not.toContain("failedCalls");
    expect(JSON.stringify(workerArgs)).not.toContain("987654321");

    flushDebugLog();
    const events = debugEvents();
    expect(events.find((event) => event.event === "model.resolved")?.data).toMatchObject({
      stage: "observer",
      model: "diag-provider/diag-model",
    });
    expect(events.find((event) => event.event === "observer.start")?.data).toMatchObject({
      model: "diag-provider/diag-model",
      thinking: "low",
    });
    expect(events.find((event) => event.event === "worker.usage")?.data).toMatchObject({
      stage: "observer",
      usage: { calls: 1, input: 11 },
    });
    expect(events.find((event) => event.event === "observer.records")?.data).toMatchObject({
      model: "diag-provider/diag-model",
      thinking: "low",
      usage: { calls: 1, input: 11 },
    });
  });

  it("attributes an entry to the successful fallback run, not the failed attempt", async () => {
    const failedUsage: WorkerCallUsage = {
      input: 5,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      durationMs: 4,
      failed: true,
    };
    let run = 0;
    runObserverSpy.mockImplementation(async (args: any) => {
      run += 1;
      if (run === 1) {
        args.onUsage?.(failedUsage);
        throw new Error("transient provider failure");
      }
      args.onUsage?.(callUsage);
      return {
        observations: [observation("aaaaaaaaaaaa", { sourceEntryIds: ["raw-1"] })],
      };
    });
    const entries = [rawMessage("raw-1", "x".repeat(2000))];
    const runtime = makeRuntime();
    const generation = runtime.captureGeneration("test-session");
    const appendEntry = vi.fn();
    let resolution = 0;
    const resolve = async () => {
      resolution += 1;
      return resolution === 1 ? resolvedModel("failed-provider", "failed-model") : resolvedModel();
    };

    await withDebugLogContext({ enabled: true }, () =>
      runObserverStage({ appendEntry } as any, runtime, ctxWith(entries), generation, resolve),
    );

    const appended = appendEntry.mock.calls[0];
    if (!appended) throw new Error("observer did not append an entry");
    const [, data] = appended as [string, Record<string, unknown>];
    // The entry belongs to the run that produced it: the failed attempt's
    // call and model stay in the stage summary, out of the memory record.
    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.usage).toEqual({
      calls: 1,
      failedCalls: 0,
      durationMs: 987_654_321,
      input: 11,
      output: 7,
      cacheRead: 3,
      cacheWrite: 2,
      modelsTried: ["diag-provider/diag-model"],
    });

    flushDebugLog();
    const summary = debugEvents().find((event) => event.event === "worker.usage");
    expect(summary?.data).toMatchObject({
      stage: "observer",
      usage: {
        calls: 2,
        failedCalls: 1,
        input: 16,
        modelsTried: ["failed-provider/failed-model", "diag-provider/diag-model"],
      },
    });
  });

  it("logs a stage usage summary for a run that records no entry", async () => {
    runObserverSpy.mockImplementation(async (args: any) => {
      args.onUsage?.(callUsage);
      return { observations: [], emptyReason: { kind: "tool_not_called" } };
    });
    const entries = [rawMessage("raw-1", "x".repeat(2000))];
    const runtime = makeRuntime();
    const generation = runtime.captureGeneration("test-session");
    const appendEntry = vi.fn();

    await withDebugLogContext({ enabled: true }, () =>
      runObserverStage({ appendEntry } as any, runtime, ctxWith(entries), generation, async () =>
        resolvedModel(),
      ),
    );

    expect(appendEntry).not.toHaveBeenCalled();
    flushDebugLog();
    const events = debugEvents();
    expect(events.find((event) => event.event === "worker.usage")?.data).toMatchObject({
      stage: "observer",
      usage: { calls: 1, input: 11, output: 7, modelsTried: ["diag-provider/diag-model"] },
    });
    expect(events.find((event) => event.event === "observer.empty")?.data).toMatchObject({
      model: "diag-provider/diag-model",
      thinking: "low",
      usage: { calls: 1, input: 11 },
    });
  });

  it("attaches the producing model, thinking and usage to a reflection entry", async () => {
    runReflectorSpy.mockImplementation(async (args: any) => {
      args.onUsage?.(callUsage);
      return { reflections: [reflection("bbbbbbbbbbbb", ["aaaaaaaaaaaa"])] };
    });
    const prior = observation("aaaaaaaaaaaa", { sourceEntryIds: ["raw-1"] });
    const entries = [
      rawMessage("raw-1", "x".repeat(2000)),
      observationsRecordedEntry(
        "marker-1",
        { observations: [prior], coversUpToId: "raw-1" },
        {
          data: {
            observations: [prior],
            coversUpToId: "raw-1",
            model: "leaky-provider/leaky-model",
            thinking: "leaky-thinking",
            usage,
          },
        },
      ),
    ];
    const runtime = makeRuntime();
    const generation = runtime.captureGeneration("test-session");
    const appendEntry = vi.fn();

    await withDebugLogContext({ enabled: true }, () =>
      runReflectorStage({ appendEntry } as any, runtime, ctxWith(entries), generation, async () =>
        resolvedModel(),
      ),
    );

    const appended = appendEntry.mock.calls[0];
    if (!appended) throw new Error("reflector did not append an entry");
    const [customType, data] = appended as [string, Record<string, unknown>];
    expect(customType).toBe(OM_REFLECTIONS_RECORDED);
    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.thinking).toBe("low");
    expect(data.usage).toMatchObject({ calls: 1, input: 11, failedCalls: 0 });

    const workerArgs = runReflectorSpy.mock.calls[0]?.[0];
    expect(JSON.stringify(workerArgs)).not.toContain("leaky-thinking");
    expect(JSON.stringify(workerArgs)).not.toContain("failedCalls");
    expect(JSON.stringify(workerArgs)).not.toContain("987654321");

    flushDebugLog();
    const events = debugEvents();
    expect(events.find((event) => event.event === "model.resolved")?.data).toMatchObject({
      stage: "reflector",
      model: "diag-provider/diag-model",
    });
    expect(events.find((event) => event.event === "reflector.start")?.data).toMatchObject({
      model: "diag-provider/diag-model",
      thinking: "low",
    });
    expect(events.find((event) => event.event === "reflector.records")?.data).toMatchObject({
      model: "diag-provider/diag-model",
      thinking: "low",
      usage: { calls: 1, input: 11 },
    });
  });

  it("attaches the producing model, thinking and usage to a drop entry", async () => {
    runDropperSpy.mockImplementation(async (args: any) => {
      args.onUsage?.(callUsage);
      return ["aaaaaaaaaaaa"];
    });
    const prior = observation("aaaaaaaaaaaa", {
      sourceEntryIds: ["raw-1"],
      relevance: "low",
    });
    const entries = [
      rawMessage("raw-1", "x".repeat(2000)),
      observationsRecordedEntry(
        "marker-1",
        { observations: [prior], coversUpToId: "raw-1" },
        {
          data: {
            observations: [prior],
            coversUpToId: "raw-1",
            model: "leaky-provider/leaky-model",
            thinking: "leaky-thinking",
            usage,
          },
        },
      ),
    ];
    const runtime = makeRuntime();
    const generation = runtime.captureGeneration("test-session");
    const appendEntry = vi.fn();

    await withDebugLogContext({ enabled: true }, () =>
      runDropperStage(
        { appendEntry } as any,
        runtime,
        ctxWith(entries),
        generation,
        async () => resolvedModel(),
        [],
        undefined,
      ),
    );

    const appended = appendEntry.mock.calls[0];
    if (!appended) throw new Error("dropper did not append an entry");
    const [customType, data] = appended as [string, Record<string, unknown>];
    expect(customType).toBe(OM_OBSERVATIONS_DROPPED);
    expect(data.model).toBe("diag-provider/diag-model");
    expect(data.thinking).toBe("low");
    expect(data.usage).toMatchObject({ calls: 1, input: 11, failedCalls: 0 });

    const workerArgs = runDropperSpy.mock.calls[0]?.[0];
    expect(JSON.stringify(workerArgs)).not.toContain("leaky-thinking");
    expect(JSON.stringify(workerArgs)).not.toContain("failedCalls");

    flushDebugLog();
    const events = debugEvents();
    expect(events.find((event) => event.event === "model.resolved")?.data).toMatchObject({
      stage: "dropper",
      model: "diag-provider/diag-model",
    });
    expect(events.find((event) => event.event === "dropper.start")?.data).toMatchObject({
      model: "diag-provider/diag-model",
      thinking: "low",
    });
    expect(events.find((event) => event.event === "dropper.records")?.data).toMatchObject({
      model: "diag-provider/diag-model",
      thinking: "low",
      usage: { calls: 1, input: 11 },
    });
  });
});
