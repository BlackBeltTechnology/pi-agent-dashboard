/**
 * Test harness for the side-thread (`/btw`) controller: a fake session (entries
 * + projected context), a faux `streamSimple` driven by scripts, a REAL
 * follow-up buffer + hand-off delivery, and recorders for every outbound frame,
 * feedback, log line and `appendEntry`.
 *
 * See change: add-btw-side-thread.
 */
import { BTW_ENTRY_TYPE, type BtwRecord, type BtwStateSnapshot } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { BtwDeltaMessage, BtwStateMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { type Mock, vi } from "vitest";
import { type BtwController, type BtwModelResolution, createBtwController, createBtwHandoffDelivery } from "../../btw-controller.js";
import { requestChars } from "../../btw-seed.js";
import { createFollowupBuffer, type FollowupBufferOptions } from "../../followup-buffer.js";

export interface Deferred<T = void> {
  promise: Promise<T>;
  resolve(v: T): void;
  reject(e: unknown): void;
}
export function deferred<T = void>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** One scripted model call. */
export interface StreamScript {
  /** Text deltas; a Deferred pauses the stream until it is resolved. */
  deltas?: Array<string | Deferred>;
  /** Emit an `error` event after the deltas. */
  error?: boolean;
  /** Throw from the stream after the deltas. */
  throws?: Error;
  /** Hold the stream open after the deltas until released (or aborted by the controller). */
  hold?: Deferred;
  inputTokens?: number;
}

export interface BtwHarnessOptions {
  contextWindow?: number;
  maxTokens?: number;
  followup?: FollowupBufferOptions;
  /** Model resolution failure message (unresolvable model). */
  unresolvable?: string;
  env?: { teamConfined?: boolean };
  /** Fixed clock (ms); `advance(ms)` moves it. */
  startMs?: number;
  /** A real pi SessionManager backing entries / branch / context / appendEntry. */
  sm?: any;
}

export function makeBtwHarness(opts: BtwHarnessOptions = {}) {
  const sessionId = "S1";
  const entries: any[] = [];
  let idSeq = 0;
  const nextEntryId = (): string => `e${++idSeq}`;
  /** The active branch (defaults to all entries). */
  let branchOverride: any[] | undefined;
  /** What `buildSessionContext().messages` returns. */
  const contextMessages: any[] = [];
  let streaming = false;
  let connected = true;
  let clock = opts.startMs ?? 1_000_000;
  let model: BtwModelResolution = opts.unresolvable
    ? { ok: false, message: opts.unresolvable }
    : {
        ok: true,
        model: { provider: "faux", id: "faux-1", api: "faux-api" },
        ref: "faux/faux-1",
        provider: "faux",
        id: "faux-1",
        api: "faux-api",
        contextWindow: opts.contextWindow ?? 200_000,
        maxTokens: opts.maxTokens ?? 4096,
      };

  const scripts: StreamScript[] = [];
  const streamCalls: Array<{ model: unknown; context: any; options: any }> = [];
  const streamSimple = vi.fn((m: unknown, context: any, options: any) => {
    streamCalls.push({ model: m, context, options });
    const script = scripts.shift() ?? { deltas: ["ok"] };
    return {
      async *[Symbol.asyncIterator]() {
        yield { type: "start" };
        for (const d of script.deltas ?? []) {
          if (typeof d === "string") yield { type: "text_delta", delta: d };
          else await d.promise;
        }
        if (script.throws) throw script.throws;
        if (script.error) {
          yield { type: "error", reason: "error", error: { errorMessage: "SECRET-PROVIDER-TEXT" } };
          return;
        }
        if (script.hold) await script.hold.promise;
        yield {
          type: "done",
          reason: "stop",
          message: {
            content: [{ type: "text", text: (script.deltas ?? []).filter((d) => typeof d === "string").join("") }],
            usage: script.inputTokens !== undefined ? { input: script.inputTokens, output: 1, cacheRead: 0, cacheWrite: 0 } : undefined,
          },
        };
      },
    };
  });

  const sent: Array<BtwStateMessage | BtwDeltaMessage> = [];
  const feedback: Array<{ status: string; message: string }> = [];
  const logs: string[] = [];
  const appendEntry = vi.fn((customType: string, data: unknown) => {
    if (opts.sm) {
      opts.sm.appendCustomEntry(customType, data);
      return;
    }
    entries.push({ type: "custom", customType, data, id: nextEntryId() });
  });
  const sendUserMessage: Mock<(...args: any[]) => any> = vi.fn();
  const sendMessage: Mock<(...args: any[]) => any> = vi.fn();
  const queueUpdates: Mock<(...args: any[]) => any> = vi.fn();
  const buffer = createFollowupBuffer(opts.followup);
  let ids = 0;

  const ctl: BtwController = createBtwController({
    sessionId: () => sessionId,
    getEntries: () => (opts.sm ? opts.sm.getEntries() : entries),
    getBranch: () => (opts.sm ? opts.sm.getBranch() : (branchOverride ?? entries)),
    getContextMessages: () => (opts.sm ? opts.sm.buildSessionContext().messages : contextMessages),
    isMainStreaming: () => streaming,
    resolveModel: () => model,
    loadStreamSimple: async () => streamSimple as never,
    appendEntry,
    delivery: createBtwHandoffDelivery({
      buffer,
      isStreaming: () => streaming,
      sendUserMessage: (text, o) => sendUserMessage(text, o),
      emitQueueUpdate: queueUpdates,
    }),
    send: (msg) => {
      sent.push(msg);
    },
    isConnected: () => connected,
    feedback: (status, message) => feedback.push({ status, message }),
    ...(opts.env ? { teamConfined: () => opts.env?.teamConfined === true } : {}), // else: the real PI_EXT_TEAM_TOOLS check
    now: () => clock,
    newId: () => `id${++ids}`,
    log: (line) => logs.push(line),
  });

  const allEntries = (): any[] => (opts.sm ? opts.sm.getEntries() : entries);
  const records = (): BtwRecord[] =>
    allEntries().filter((e) => e.type === "custom" && e.customType === BTW_ENTRY_TYPE).map((e) => e.data as BtwRecord);
  const states = (): BtwStateSnapshot[] => sent.filter((m): m is BtwStateMessage => m.type === "btw_state").map((m) => m.state);

  return {
    sessionId,
    ctl,
    entries,
    contextMessages,
    sent,
    feedback,
    logs,
    appendEntry,
    sendUserMessage,
    sendMessage,
    queueUpdates,
    buffer,
    streamSimple,
    streamCalls,
    records,
    states,
    lastState: (): BtwStateSnapshot => {
      const all = states();
      return all[all.length - 1] as BtwStateSnapshot;
    },
    deltas: (): BtwDeltaMessage[] => sent.filter((m): m is BtwDeltaMessage => m.type === "btw_delta"),
    queue: (...s: StreamScript[]) => scripts.push(...s),
    setStreaming: (v: boolean) => {
      streaming = v;
    },
    setConnected: (v: boolean) => {
      connected = v;
    },
    setBranch: (b: any[] | undefined) => {
      branchOverride = b;
    },
    setModel: (m: BtwModelResolution) => {
      model = m;
    },
    advance: (ms: number) => {
      clock += ms;
    },
    /** Append a main-session message entry (and its projection). */
    addMain: (role: "user" | "assistant", text: string): string => {
      if (opts.sm) {
        return opts.sm.appendMessage(
          role === "user" ? { role, content: text, timestamp: 1 } : { role, content: [{ type: "text", text }], timestamp: 1 },
        );
      }
      const id = nextEntryId();
      const message = role === "user" ? { role, content: text } : { role, content: [{ type: "text", text }] };
      entries.push({ type: "message", id, message });
      contextMessages.push(message);
      return id;
    },
    /** Entry id of the last entry. */
    lastEntryId: (): string => allEntries()[allEntries().length - 1]?.id,
    /** `systemPrompt + message text` chars of streamSimple call `i`. */
    chars: (i = 0): number => requestChars(streamCalls[i].context.systemPrompt, streamCalls[i].context.messages),
    /** The first message of call `i` as text. */
    firstMessageText: (i = 0): string => {
      const m = streamCalls[i].context.messages[0];
      return typeof m.content === "string" ? m.content : m.content.map((p: any) => p.text).join("");
    },
    ask: (text: string) => ctl.handleCommand({ op: "ask", text }),
  };
}

export type BtwHarness = ReturnType<typeof makeBtwHarness>;

/** Let pending microtasks / timers run. */
export const tick = (): Promise<void> => new Promise((r) => setImmediate(r));
