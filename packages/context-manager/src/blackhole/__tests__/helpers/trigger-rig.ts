// Part of the pi-blackhole fork; not upstream code.
/**
 * Unit rig for the boundary compaction consumer (`registerCompactionTrigger`): a fake `pi`
 * that captures the handlers, a real `Runtime` with a pinned config, a fake session manager over a
 * hand-built branch (real pi entry shapes, so the vendored `prepareCompaction` and the shared
 * builder run for real), and boundary events shaped like pi's.
 */
import { vi } from "vitest";
import { registerCompactionTrigger } from "../../om/compaction-trigger.js";
import { Runtime } from "../../om/runtime.js";

type Entry = Record<string, any>;
const TS = "2026-01-01T00:00:00.000Z";

/** Builds a linear branch of pi session entries (`parentId` chained). */
export class BranchBuilder {
  readonly entries: Entry[] = [];
  private n = 0;

  private push(entry: Record<string, any>): Entry {
    const full = { parentId: this.entries.at(-1)?.id ?? null, timestamp: TS, ...entry, id: entry.id ?? `e${++this.n}` };
    this.entries.push(full);
    return full;
  }

  user(text: string, id?: string): Entry {
    return this.push({ id, type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp: 0 } });
  }

  /** An assistant message; `calls` are tool-call ids it issues. */
  assistant(text: string, calls: string[] = [], id?: string): Entry {
    const content: Record<string, unknown>[] = [{ type: "text", text }];
    for (const c of calls) content.push({ type: "toolCall", id: c, name: "bash", arguments: { command: "echo" } });
    return this.push({
      id,
      type: "message",
      message: {
        role: "assistant",
        content,
        api: "faux",
        provider: "faux",
        model: "m",
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: calls.length ? "toolUse" : "stop",
        timestamp: 0,
      },
    });
  }

  toolResult(callId: string, text: string, id?: string): Entry {
    return this.push({ id, type: "message", message: { role: "toolResult", toolCallId: callId, toolName: "bash", content: [{ type: "text", text }], isError: false, timestamp: 0 } });
  }

  custom(customType: string, data: unknown = {}): Entry {
    return this.push({ type: "custom", customType, data });
  }

  compaction(firstKeptEntryId: string, summary = "previous summary", details: unknown = undefined): Entry {
    return this.push({ type: "compaction", summary, firstKeptEntryId, tokensBefore: 100, ...(details ? { details } : {}) });
  }

  /** `turns` user/assistant exchanges of `chars` characters each (4 chars ≈ 1 token). */
  exchanges(turns: number, chars = 400): this {
    for (let i = 0; i < turns; i++) {
      this.user(`question ${i} ${"q".repeat(chars)}`);
      this.assistant(`answer ${i} ${"a".repeat(chars)}`);
    }
    return this;
  }

  /** Alternating user/assistant messages whose texts have the given lengths (≈ length/4 tokens each). */
  static fromLengths(lengths: number[]): BranchBuilder {
    const b = new BranchBuilder();
    lengths.forEach((n, i) => (i % 2 === 0 ? b.user("u".repeat(n)) : b.assistant("a".repeat(n))));
    return b;
  }

  /** The model-visible messages (what pi's `event.context.contextMessages` holds). */
  messages(): any[] {
    return this.entries.filter((e) => e.type === "message").map((e) => e.message);
  }
}

export interface RigOptions {
  /** Config overrides on the runtime (default: `compactAfterTokens: 20`, `midRunCompaction: "resume"`, no OM). */
  config?: Record<string, unknown>;
  persisted?: boolean;
  /** What `pi.getSettings()` returns (default: a tiny `keepRecentTokens` so a small branch can be compacted). */
  settings?: Record<string, unknown>;
  model?: Record<string, unknown> | undefined;
}

export function triggerRig(opts: RigOptions = {}) {
  /** The first handler registered per event (the trigger's, when it registers that event); `all` holds every one. */
  const handlers = new Map<string, (event: any, ctx: any) => unknown>();
  const all = new Map<string, ((event: any, ctx: any) => unknown)[]>();
  const pi = {
    on: vi.fn((name: string, cb: (event: any, ctx: any) => unknown) => {
      if (!handlers.has(name)) handlers.set(name, cb);
      all.set(name, [...(all.get(name) ?? []), cb]);
    }),
    getSettings: vi.fn(() => opts.settings ?? { compaction: { keepRecentTokens: 1 } }),
    appendEntry: vi.fn(),
    sendMessage: vi.fn(),
  };
  const runtime = new Runtime();
  runtime.config = { ...runtime.config, memory: false, compaction: "auto", compactAfterTokens: 20, midRunCompaction: "resume", ...opts.config } as Runtime["config"];
  runtime.configLoaded = true;
  registerCompactionTrigger(pi as never, runtime);

  let branch: Entry[] = [];
  const notices: { message: string; level?: string }[] = [];
  const ctx = {
    cwd: "/tmp/context-manager-trigger-rig",
    hasUI: true,
    ui: { notify: vi.fn((message: string, level?: string) => void notices.push({ message, level })) },
    model: "model" in opts ? opts.model : { provider: "faux", id: "m", contextWindow: 128_000 },
    signal: undefined as AbortSignal | undefined,
    sessionManager: {
      getBranch: () => branch,
      getEntries: () => branch,
      getSessionId: () => "session-1",
      getSessionFile: () => undefined,
      isPersisted: () => opts.persisted ?? true,
    },
    compact: vi.fn(),
    getSystemPrompt: () => "",
  };

  const event = (type: "turn_end" | "agent_before_settle", extra: Record<string, unknown> = {}) => ({
    type,
    entries: [] as unknown[],
    continue: false,
    outcome: "completed",
    context: { contextMessages: branch.filter((e) => e.type === "message").map((e) => e.message), canContinue: true },
    ...(type === "turn_end" ? { turnIndex: 0, toolResults: [], toolResultEntryIds: [] } : {}),
    ...extra,
  });

  return {
    pi,
    runtime,
    ctx,
    notices,
    setBranch: (b: Entry[]) => void (branch = b),
    /** Start a run (what `agent_start` does for the consumer). */
    agentStart: () => {
      for (const h of all.get("agent_start") ?? []) h({ type: "agent_start" }, ctx);
    },
    turnEnd: (extra?: Record<string, unknown>): Promise<any> => Promise.resolve(handlers.get("turn_end")!(event("turn_end", extra), ctx)),
    settle: (extra?: Record<string, unknown>): Promise<any> => Promise.resolve(handlers.get("agent_before_settle")!(event("agent_before_settle", extra), ctx)),
    handlers,
    all,
  };
}

/** The compaction draft in a boundary result, if any. */
export const draftOf = (result: { entries?: Entry[] } | undefined): Entry | undefined => result?.entries?.find((e) => e.type === "compaction");
