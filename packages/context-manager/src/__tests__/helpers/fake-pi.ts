// Multi-extension fake-pi runner. Loads several extension factories in a
// configurable order against one shared fake `pi` host and composes their
// handlers with pi's own semantics, copied from pi 1.8 `ExtensionRunner`
// (dist/core/extensions/runner.js):
//   before_agent_start: handlers chain over ONE mutable `systemPromptOptions`;
//     a returned `systemPrompt` sets `forceSystemPrompt` (later handlers see it).
//   tool_result: handlers chain; `content` without `structuredContent` clears
//     the structured copy; `details`/`structuredContent`/`isError`/`usage`
//     replace field-wise; a throwing handler is caught and recorded.
//   tool_call: first `{ block: true }` stops dispatch; a throwing handler
//     PROPAGATES (pi does not catch it).
// Events are passed through unchanged, so a nested event (`parentToolCallId`)
// reaches handlers exactly as the caller built it.
// See change: context-manager-kernel (task 2.1).

export type Handler = (event: Record<string, unknown>, ctx: FakeCtx) => unknown;

export interface FakeSourceInfo {
  path: string;
  source: string;
  scope: "user" | "project" | "temporary";
  origin: "package" | "top-level";
  baseDir?: string;
}

export interface FakeTool {
  name: string;
  description?: string;
  parameters?: unknown;
  execute?: (...args: unknown[]) => unknown;
  [key: string]: unknown;
}

export interface FakeToolInfo {
  name: string;
  description: string;
  parameters: unknown;
  sourceInfo: FakeSourceInfo;
}

export interface FakeCtx {
  cwd: string;
  hasUI: false;
  /** Stable identity across `/reload`, like pi's per-session SessionManager; `getEntries()` lists the session's entries. */
  sessionManager: { getEntries(): unknown[] };
  ui: { notify: (message: string, level?: string) => void };
  getSystemPrompt: () => string;
}

export type FakePiApi = Record<string, unknown>;

export interface FakeExtension {
  /** Label for diagnostics and `ownerOf`. */
  name: string;
  factory: (pi: FakePiApi) => void | Promise<void>;
  /** Recorded as `sourceInfo` on every tool this extension registers. */
  sourceInfo?: Partial<FakeSourceInfo>;
}

export interface SystemPromptOptions {
  cwd: string;
  contextFiles?: unknown;
  sections: Record<string, string>;
  forceSystemPrompt?: string;
  [key: string]: unknown;
}

export interface BeforeAgentStartTrigger {
  messageType: "user" | "custom";
  prompt?: string;
  message?: unknown;
}

export interface BeforeAgentStartOutcome {
  messages: unknown[];
  systemPromptOptions: SystemPromptOptions;
  /** Rendered prompt: the forced text when forced, else the sections in insertion order. */
  systemPrompt: string;
}

export interface HandlerError {
  extension: string;
  event: string;
  error: string;
}

export interface FakePiOptions {
  /** Extensions in LOAD ORDER (handler order follows it). */
  extensions: FakeExtension[];
  cwd: string;
  /** Tools the host starts with (the built-ins); all active. Default `read bash edit write`. */
  builtinTools?: string[];
  /** Session entries already on file (a resumed session): what `sessionManager.getEntries()` returns first. */
  entries?: unknown[];
}

interface Registration {
  ext: string;
  fn: Handler;
}

const renderPrompt = (opts: SystemPromptOptions): string =>
  opts.forceSystemPrompt !== undefined
    ? opts.forceSystemPrompt
    : Object.values(opts.sections)
        .filter(Boolean)
        .join("\n\n");

/** Wrap a real extension factory (typed against pi's `ExtensionAPI`) as a fake extension. */
export const fromPiFactory = (
  name: string,
  factory: (pi: never) => void | Promise<void>,
  sourceInfo?: Partial<FakeSourceInfo>,
): FakeExtension => ({ name, factory: factory as unknown as FakeExtension["factory"], sourceInfo });

/** Both orders of two extensions, for "both load orders" scenarios. */
export const bothOrders = <T>(a: T, b: T): [T, T][] => [
  [a, b],
  [b, a],
];

/** pi's tool_result field-wise merge into `current`; true when any field changed. */
function mergeToolResult(current: Record<string, unknown>, r: Record<string, unknown>): boolean {
  let changed = false;
  if (r.content !== undefined) {
    current.content = r.content;
    // structured content not replaced along with the content may no longer match it
    if (r.structuredContent === undefined) delete current.structuredContent;
    changed = true;
  }
  for (const key of ["details", "structuredContent", "isError", "usage"] as const) {
    if (r[key] !== undefined) {
      current[key] = r[key];
      changed = true;
    }
  }
  return changed;
}

export class FakePi {
  readonly cwd: string;
  readonly ctx: FakeCtx;
  /** Handler errors swallowed by pi's own runner semantics (everything but `tool_call`). */
  readonly errors: HandlerError[] = [];
  /** `pi.sendMessage` / `pi.appendEntry` calls, in order. */
  readonly sent: { kind: "message" | "entry"; payload: unknown }[] = [];
  /** Every `pi.on(event)` call across all generations: `{ext, event}`. */
  readonly onCalls: { ext: string; event: string }[] = [];
  readonly notifications: { message: string; level?: string }[] = [];
  /** The session's entries: seeded by `options.entries`; each `before_agent_start` message is appended as a `custom_message` entry, as pi persists it. */
  readonly entries: unknown[];
  private readonly extensions: FakeExtension[];
  private handlers = new Map<string, Registration[]>();
  private tools = new Map<string, { info: FakeToolInfo; def: FakeTool }>();
  private commands = new Map<string, { ext: string; handler: (args: string, ctx: FakeCtx) => unknown }>();
  private active: string[];
  private readonly builtin: string[];
  private booted = false;

  constructor(options: FakePiOptions) {
    this.cwd = options.cwd;
    this.extensions = options.extensions;
    this.builtin = options.builtinTools ?? ["read", "bash", "edit", "write"];
    this.active = [...this.builtin];
    this.entries = [...(options.entries ?? [])];
    const sessionManager = { getEntries: () => [...this.entries] };
    this.ctx = {
      cwd: this.cwd,
      hasUI: false,
      sessionManager,
      ui: { notify: (message, level) => this.notifications.push({ message, level }) },
      getSystemPrompt: () => "",
    };
  }

  /** Run every factory in load order, then emit `session_start`. Idempotent per generation. */
  async start(reason: "startup" | "reload" = "startup", options: { sessionStart?: boolean } = {}): Promise<void> {
    if (this.booted) throw new Error("FakePi already started; call reload()");
    this.booted = true;
    this.handlers = new Map();
    this.tools = new Map();
    this.commands = new Map();
    this.active = [...this.builtin];
    for (const b of this.builtin) {
      this.tools.set(b, {
        def: { name: b },
        info: {
          name: b,
          description: b,
          parameters: {},
          sourceInfo: { path: `builtin:${b}`, source: "builtin", scope: "temporary", origin: "top-level" },
        },
      });
    }
    for (const ext of this.extensions) await ext.factory(this.apiFor(ext));
    // `sessionStart: false` is an SDK-style run that never emits `session_start`.
    if (options.sessionStart !== false) await this.emit("session_start", { reason });
  }

  /** Simulated `/reload`: `session_shutdown` → handlers dropped → factories re-run → `session_start`. */
  async reload(): Promise<void> {
    await this.emit("session_shutdown", { reason: "reload" });
    this.booted = false;
    await this.start("reload");
  }

  /** Emit an event to every handler in load order (pi-style snapshot; throws are recorded). */
  async emit(event: string, payload: Record<string, unknown> = {}): Promise<unknown[]> {
    const results: unknown[] = [];
    const piEvent = { type: event, ...payload }; // one object for every handler, as pi's `emit` passes it
    for (const { ext, fn } of this.snapshot(event)) {
      try {
        results.push(await fn(piEvent, this.ctx));
      } catch (err) {
        this.errors.push({ extension: ext, event, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return results;
  }

  async turnStart(turnIndex = 0): Promise<void> {
    await this.emit("turn_start", { turnIndex, timestamp: Date.now() });
  }

  /** pi `emitBeforeAgentStart`: chain handlers over one mutable options object. */
  async beforeAgentStart(
    trigger: BeforeAgentStartTrigger,
    options: Partial<SystemPromptOptions> = {},
  ): Promise<BeforeAgentStartOutcome> {
    const systemPromptOptions: SystemPromptOptions = {
      cwd: this.cwd,
      ...options,
      sections: { ...(options.sections ?? {}) },
    };
    const messages: unknown[] = [];
    for (const { ext, fn } of this.snapshot("before_agent_start")) {
      try {
        const event = {
          ...trigger,
          type: "before_agent_start",
          get systemPrompt() {
            return renderPrompt(systemPromptOptions);
          },
          systemPromptOptions,
        };
        const result = (await fn(event, this.ctx)) as { message?: unknown; systemPrompt?: string } | undefined;
        if (result) {
          if (result.message) {
            messages.push(result.message);
            const m = result.message as { customType?: string; content?: unknown; display?: boolean; details?: unknown };
            this.entries.push({ type: "custom_message", customType: m.customType, content: m.content, display: m.display, details: m.details });
          }
          if (result.systemPrompt !== undefined) systemPromptOptions.forceSystemPrompt = result.systemPrompt;
        }
      } catch (err) {
        this.errors.push({
          extension: ext,
          event: "before_agent_start",
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { messages, systemPromptOptions, systemPrompt: renderPrompt(systemPromptOptions) };
  }

  /** pi `emitToolCall`: first block wins; a throw propagates. */
  async toolCall(event: Record<string, unknown>): Promise<{ block?: boolean; reason?: string } | undefined> {
    let result: { block?: boolean; reason?: string } | undefined;
    const piEvent = { type: "tool_call", ...event }; // one object for every handler, as pi's `emitToolCall` passes it
    for (const { fn } of this.snapshot("tool_call")) {
      const r = (await fn(piEvent, this.ctx)) as typeof result;
      if (r) {
        result = r;
        if (r.block) return r;
      }
    }
    return result;
  }

  /** pi `emitToolResult`: returns the composed fields, or undefined when no handler modified. */
  async toolResult(event: Record<string, unknown>): Promise<Record<string, unknown> | undefined> {
    const current: Record<string, unknown> = { type: "tool_result", ...event };
    let modified = false;
    for (const { ext, fn } of this.snapshot("tool_result")) {
      try {
        const r = (await fn(current, this.ctx)) as Record<string, unknown> | undefined;
        if (r && mergeToolResult(current, r)) modified = true;
      } catch (err) {
        this.errors.push({ extension: ext, event: "tool_result", error: err instanceof Error ? err.message : String(err) });
      }
    }
    if (!modified) return undefined;
    const { content, details, structuredContent, isError, usage } = current;
    return { content, details, structuredContent, isError, usage };
  }

  /** `pi.getAllTools()`, as seen by extensions. */
  getAllTools(): FakeToolInfo[] {
    return [...this.tools.values()].map((t) => t.info);
  }

  getActiveTools(): string[] {
    return [...this.active];
  }

  async runCommand(name: string, args = ""): Promise<unknown> {
    const cmd = this.commands.get(name);
    if (!cmd) throw new Error(`no command registered: /${name}`);
    return cmd.handler(args, this.ctx);
  }

  hasCommand(name: string): boolean {
    return this.commands.has(name);
  }

  /** Count of handlers registered for `event` by `ext` (all extensions when omitted). */
  handlerCount(event: string, ext?: string): number {
    return (this.handlers.get(event) ?? []).filter((h) => !ext || h.ext === ext).length;
  }

  /** Events registered through `pi.on` in the CURRENT generation, per extension. */
  registeredEvents(ext: string): string[] {
    const out: string[] = [];
    for (const [event, regs] of this.handlers) if (regs.some((r) => r.ext === ext)) out.push(event);
    return out;
  }

  /** Execute a registered tool's body with the fake context. */
  async callTool(name: string, params: unknown, signal?: AbortSignal): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool?.def.execute) throw new Error(`tool not executable: ${name}`);
    return tool.def.execute(`call-${name}`, params, signal, undefined, this.ctx);
  }

  private snapshot(event: string): Registration[] {
    return [...(this.handlers.get(event) ?? [])];
  }

  private apiFor(ext: FakeExtension): FakePiApi {
    const sourceInfo: FakeSourceInfo = {
      path: `<fake:${ext.name}>`,
      source: `fake:${ext.name}`,
      scope: "temporary",
      origin: "top-level",
      ...ext.sourceInfo,
    };
    const api: FakePiApi = {
      on: (event: string, fn: Handler) => {
        this.onCalls.push({ ext: ext.name, event });
        const list = this.handlers.get(event) ?? [];
        list.push({ ext: ext.name, fn });
        this.handlers.set(event, list);
      },
      registerTool: (def: FakeTool) => {
        this.tools.set(def.name, {
          def,
          info: {
            name: def.name,
            description: def.description ?? "",
            parameters: def.parameters ?? {},
            sourceInfo,
          },
        });
        // pi activates a newly registered tool; a prior setActiveTools is not re-applied.
        if (!this.active.includes(def.name)) this.active.push(def.name);
      },
      registerCommand: (name: string, options: { handler: (args: string, ctx: FakeCtx) => unknown }) => {
        this.commands.set(name, { ext: ext.name, handler: options.handler });
      },
      getAllTools: () => this.getAllTools(),
      getActiveTools: () => this.getActiveTools(),
      setActiveTools: (names: string[]) => {
        this.active = names.filter((n) => this.tools.has(n));
      },
      sendMessage: (payload: unknown) => this.sent.push({ kind: "message", payload }),
      appendEntry: (customType: string, data: unknown) => this.sent.push({ kind: "entry", payload: { customType, data } }),
    };
    // Fail loudly on an API the fake does not model rather than returning undefined.
    return new Proxy(api, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && !(prop in target) && prop !== "then") {
          throw new Error(`fake-pi: pi.${prop} is not modelled (extension ${ext.name}); add it to helpers/fake-pi.ts`);
        }
        return Reflect.get(target, prop, receiver);
      },
    });
  }
}

export const createFakePi = (options: FakePiOptions): FakePi => new FakePi(options);
