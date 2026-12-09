// Forked from pi-blackhole v0.5.20 src/om/worker-usage.ts (MIT, © 2026 k0valik).
/**
 * Worker usage diagnostics (#200).
 *
 * Captures provider-reported usage from assistant messages while a worker
 * stream runs and aggregates it per producing run and per stage invocation.
 * The snapshot is written to ledger entry data and the debug log only — worker
 * prompts never receive it.
 */
import type { ModelThinkingLevel } from "@earendil-works/pi-ai";
import type { WorkerDiagnostics, WorkerUsage } from "./ledger/types.js";

export type WorkerCallUsage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  durationMs: number;
  failed: boolean;
};

export type UsageCaptureState = {
  sawTurnEndUsage: boolean;
};

function nonNegative(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Extract the usage block of an assistant message. Non-assistant messages and
 * legacy assistant messages without usage are ignored.
 */
export function assistantMessageUsage(message: unknown): WorkerCallUsage | undefined {
  if (!message || typeof message !== "object") return undefined;
  const record = message as {
    role?: unknown;
    usage?: unknown;
    durationMs?: unknown;
    stopReason?: unknown;
  };
  if (record.role !== "assistant") return undefined;
  if (!record.usage || typeof record.usage !== "object") return undefined;
  const usage = record.usage as Record<string, unknown>;
  return {
    input: nonNegative(usage.input),
    output: nonNegative(usage.output),
    cacheRead: nonNegative(usage.cacheRead),
    cacheWrite: nonNegative(usage.cacheWrite),
    durationMs: nonNegative(record.durationMs),
    failed: record.stopReason === "error",
  };
}

/**
 * Capture usage from one stream event. `turn_end` is preferred because it
 * arrives per assistant message even when the run later fails; `agent_end`
 * is the fallback for hosts that only emit the terminal transcript.
 */
export function captureStreamEventUsage(
  event: { type?: unknown; message?: unknown; messages?: unknown },
  state: UsageCaptureState,
  onUsage: ((usage: WorkerCallUsage) => void) | undefined,
): void {
  if (!onUsage) return;
  if (event.type === "turn_end") {
    const call = assistantMessageUsage(event.message);
    if (!call) return;
    state.sawTurnEndUsage = true;
    onUsage(call);
    return;
  }
  if (event.type !== "agent_end" || state.sawTurnEndUsage) return;
  const messages = Array.isArray(event.messages) ? event.messages : [];
  for (const message of messages) {
    const call = assistantMessageUsage(message);
    if (!call) continue;
    state.sawTurnEndUsage = true;
    onUsage(call);
  }
}

/** Exact provider/model identity used in diagnostics (not a normalized key). */
export function modelIdentity(model: { provider?: unknown; id?: unknown }): string | undefined {
  if (typeof model.provider !== "string" || typeof model.id !== "string") return undefined;
  const provider = model.provider.trim();
  const id = model.id.trim();
  return provider && id ? `${provider}/${id}` : undefined;
}

export class WorkerUsageTracker {
  private calls = 0;
  private failedCalls = 0;
  private durationMs = 0;
  private input = 0;
  private output = 0;
  private cacheRead = 0;
  private cacheWrite = 0;
  private readonly modelsTried: string[] = [];
  private readonly seenModels = new Set<string>();

  recordModel(model: { provider?: unknown; id?: unknown }): string | undefined {
    const identity = modelIdentity(model);
    if (!identity || this.seenModels.has(identity)) return identity;
    this.seenModels.add(identity);
    this.modelsTried.push(identity);
    return identity;
  }

  recordCall(call: WorkerCallUsage): void {
    this.calls += 1;
    if (call.failed) this.failedCalls += 1;
    this.durationMs += call.durationMs;
    this.input += call.input;
    this.output += call.output;
    this.cacheRead += call.cacheRead;
    this.cacheWrite += call.cacheWrite;
  }

  snapshot(): WorkerUsage {
    return {
      calls: this.calls,
      failedCalls: this.failedCalls,
      durationMs: this.durationMs,
      input: this.input,
      output: this.output,
      cacheRead: this.cacheRead,
      cacheWrite: this.cacheWrite,
      modelsTried: [...this.modelsTried],
    };
  }
}

/** Diagnostics for a produced entry, built where the producing model is known. */
export function workerDiagnostics(
  model: { provider?: unknown; id?: unknown } | undefined,
  thinking: ModelThinkingLevel | undefined,
  usage: WorkerUsageTracker,
): WorkerDiagnostics {
  const identity = model ? modelIdentity(model) : undefined;
  return {
    ...(identity ? { model: identity } : {}),
    ...(thinking ? { thinking } : {}),
    usage: usage.snapshot(),
  };
}
