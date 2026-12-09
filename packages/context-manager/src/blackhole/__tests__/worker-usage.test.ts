// Forked from pi-blackhole v0.5.20 tests/worker-usage.test.ts (MIT, © 2026 k0valik).
/**
 * Worker usage diagnostics (#200): provider usage is captured from assistant
 * messages in each worker stream and aggregated per stage invocation. The
 * tracker feeds entry-level metadata only; it must never enter a worker prompt.
 */
import { describe, expect, it } from "vitest";

import { runDropper } from "../om/agents/dropper/agent.js";
import { runObserver } from "../om/agents/observer/agent.js";
import { runReflector } from "../om/agents/reflector/agent.js";
import {
  assistantMessageUsage,
  type WorkerCallUsage,
  WorkerUsageTracker,
} from "../om/worker-usage.js";
import { observation } from "./fixtures/session.js";

interface FakeAssistantMessage {
  role: "assistant";
  stopReason: string;
  usage: Record<string, number>;
  durationMs: number;
}

function assistantMessage(overrides: Partial<FakeAssistantMessage> = {}): FakeAssistantMessage {
  return {
    role: "assistant",
    stopReason: "stop",
    usage: {
      input: 10,
      output: 5,
      cacheRead: 3,
      cacheWrite: 2,
      totalTokens: 20,
    },
    durationMs: 123,
    ...overrides,
  };
}

function eventLoop(events: unknown[]): any {
  return ((_prompts: unknown, _context: unknown, _config: unknown) => ({
    async *[Symbol.asyncIterator]() {
      for (const event of events) yield event;
    },
    result: async () => ({}),
  })) as any;
}

const observerArgs = {
  model: {} as any,
  apiKey: "test",
  priorReflections: [],
  priorObservations: [],
  chunk: "A chunk worth observing.",
  allowedSourceEntryIds: ["raw-1"],
};

const reflectorArgs = {
  model: {} as any,
  apiKey: "test",
  reflections: [],
  observations: [observation("aaaaaaaaaaaa")],
};

const dropperArgs = {
  model: {} as any,
  apiKey: "test",
  reflections: [],
  observations: [observation("aaaaaaaaaaaa", { relevance: "low" })],
  budgetTokens: 100,
};

async function runWithUsage(
  agent: "observer" | "reflector" | "dropper",
  loop: any,
  onUsage: (usage: WorkerCallUsage) => void,
): Promise<void> {
  if (agent === "observer") {
    await runObserver({ ...observerArgs, agentLoop: loop, onUsage });
    return;
  }
  if (agent === "reflector") {
    await runReflector({ ...reflectorArgs, agentLoop: loop, onUsage });
    return;
  }
  await runDropper({ ...dropperArgs, agentLoop: loop, onUsage });
}

describe("WorkerUsageTracker", () => {
  it("aggregates calls, failures, token fields, duration and deduped models", () => {
    const tracker = new WorkerUsageTracker();
    tracker.recordModel({ provider: "openai", id: "gpt-5" });
    tracker.recordModel({ provider: "openai", id: "gpt-5" });
    tracker.recordModel({ provider: "anthropic", id: "claude" });
    tracker.recordCall({
      input: 10,
      output: 5,
      cacheRead: 3,
      cacheWrite: 2,
      durationMs: 100,
      failed: false,
    });
    tracker.recordCall({
      input: 20,
      output: 7,
      cacheRead: 1,
      cacheWrite: 0,
      durationMs: 50,
      failed: true,
    });

    expect(tracker.snapshot()).toEqual({
      calls: 2,
      failedCalls: 1,
      durationMs: 150,
      input: 30,
      output: 12,
      cacheRead: 4,
      cacheWrite: 2,
      modelsTried: ["openai/gpt-5", "anthropic/claude"],
    });
  });

  it("reports a zeroed snapshot before any call", () => {
    expect(new WorkerUsageTracker().snapshot()).toEqual({
      calls: 0,
      failedCalls: 0,
      durationMs: 0,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      modelsTried: [],
    });
  });
});

describe("assistantMessageUsage", () => {
  it("extracts usage and duration from an assistant message", () => {
    expect(assistantMessageUsage(assistantMessage())).toEqual({
      input: 10,
      output: 5,
      cacheRead: 3,
      cacheWrite: 2,
      durationMs: 123,
      failed: false,
    });
  });

  it("marks an error stop reason as a failed call", () => {
    expect(assistantMessageUsage(assistantMessage({ stopReason: "error" }))).toMatchObject({
      failed: true,
    });
  });

  it("ignores non-assistant messages", () => {
    expect(assistantMessageUsage({ role: "user", usage: { input: 1 } })).toBeUndefined();
  });

  it("ignores assistant messages without usage", () => {
    expect(assistantMessageUsage({ role: "assistant", stopReason: "stop" })).toBeUndefined();
  });

  it("coerces malformed numeric fields to zero", () => {
    expect(
      assistantMessageUsage(
        assistantMessage({ usage: { input: -1, output: Number.NaN, cacheRead: "3" as never } }),
      ),
    ).toEqual({
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      durationMs: 123,
      failed: false,
    });
  });
});

describe("worker onUsage wiring", () => {
  it.each(["observer", "reflector", "dropper"] as const)(
    "%s captures usage from turn_end",
    async (agent) => {
      const seen: WorkerCallUsage[] = [];
      await runWithUsage(
        agent,
        eventLoop([{ type: "turn_end", message: assistantMessage() }]),
        (usage) => seen.push(usage),
      );

      expect(seen).toEqual([
        {
          input: 10,
          output: 5,
          cacheRead: 3,
          cacheWrite: 2,
          durationMs: 123,
          failed: false,
        },
      ]);
    },
  );

  it.each(["observer", "reflector", "dropper"] as const)(
    "%s falls back to agent_end messages when no turn_end usage was seen",
    async (agent) => {
      const seen: WorkerCallUsage[] = [];
      await runWithAgentEndFallback(agent, (usage) => seen.push(usage));

      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ input: 10, output: 5, failed: false });
    },
  );

  it.each(["observer", "reflector", "dropper"] as const)(
    "%s does not double-count a turn_end message repeated in agent_end",
    async (agent) => {
      const seen: WorkerCallUsage[] = [];
      const message = assistantMessage();
      await runWithUsage(
        agent,
        eventLoop([
          { type: "turn_end", message },
          { type: "agent_end", messages: [message] },
        ]),
        (usage) => seen.push(usage),
      );

      expect(seen).toHaveLength(1);
    },
  );
});

async function runWithAgentEndFallback(
  agent: "observer" | "reflector" | "dropper",
  onUsage: (usage: WorkerCallUsage) => void,
): Promise<void> {
  await runWithUsage(
    agent,
    eventLoop([{ type: "agent_end", messages: [assistantMessage()] }]),
    onUsage,
  );
}
