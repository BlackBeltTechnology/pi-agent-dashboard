/** Fake pi ExtensionAPI + ctx for extension unit tests (pattern of kb-extension kb-get-tool.test.ts). */
import simExtension from "../../extension.js";

export type Entry = {
  type: string;
  customType?: string;
  details?: unknown;
  data?: unknown;
  content?: unknown;
  message?: { role: string; content: unknown };
};

export interface Tool {
  name: string;
  defaultActive?: boolean;
  promptSnippet?: string;
  promptGuidelines?: string[];
  execute: (id: string, params: Record<string, unknown>, signal: undefined, onUpdate: undefined, ctx: unknown) => Promise<{ content: { text: string }[]; details: Record<string, unknown> }>;
}

export interface Sent {
  message: { customType: string; content: string; details: { scopeKey: string; [k: string]: unknown } };
  options: { deliverAs?: string; triggerTurn?: boolean };
}

export function fakePi(opts: { cwd: string; active?: string[]; branch?: Entry[]; sessionId?: string; model?: string; /** Tool names a folder policy removes. */ blocked?: string[] }) {
  const handlers = new Map<string, Array<(e: unknown, ctx: unknown) => unknown>>();
  const tools = new Map<string, Tool>();
  const sent: Sent[] = [];
  const appended: Array<{ customType: string; data: unknown }> = [];
  const setCalls: string[][] = [];
  let loaded = false;
  let active = [...(opts.active ?? ["read", "bash", "edit", "write"])];
  const state = {
    cwd: opts.cwd,
    branch: [...(opts.branch ?? [])] as Entry[],
    /** Context entries (compaction applied); defaults to the branch. */
    context: null as Entry[] | null,
  };
  const pi = {
    on: (ev: string, h: (e: unknown, ctx: unknown) => unknown) => handlers.set(ev, [...(handlers.get(ev) ?? []), h]),
    registerTool: (t: Tool) => {
      tools.set(t.name, t);
      // Like pi: a tool registered after load becomes active, unless it opts out or the session's policy removes it.
      if (loaded && t.defaultActive !== false && !active.includes(t.name) && !opts.blocked?.includes(t.name)) active = [...active, t.name];
    },
    sendMessage: (message: Sent["message"], options: Sent["options"]) => sent.push({ message, options }),
    appendEntry: (customType: string, data: unknown) => {
      appended.push({ customType, data });
      state.branch.push({ type: "custom", customType, data });
    },
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      setCalls.push(names);
      active = [...names];
    },
  };
  const ctx = () => ({
    cwd: state.cwd,
    model: { id: opts.model ?? "faux-1", provider: "faux" },
    sessionManager: {
      getBranch: () => state.branch,
      buildContextEntries: () => state.context ?? state.branch,
      getSessionId: () => opts.sessionId ?? "s-1",
    },
  });
  simExtension(pi as never);
  loaded = true;
  const fire = async (ev: string, event: Record<string, unknown> = {}) => {
    for (const h of handlers.get(ev) ?? []) await h(event, ctx());
  };
  return {
    pi,
    state,
    tools,
    sent,
    appended,
    setCalls,
    active: () => active,
    fire,
    /** Simulate pi persisting every queued steer into the branch. */
    persistSent: () => {
      for (const s of sent) {
        if (!state.branch.some((e) => e.details === s.message.details))
          state.branch.push({ type: "custom_message", customType: s.message.customType, content: s.message.content, details: s.message.details });
      }
    },
    edit: (path: string, toolName = "edit", isError = false) =>
      fire("tool_result", { toolName, input: { path }, isError, content: [] }),
    job: (params: Record<string, unknown>) => tools.get("sim_job")!.execute("id", params, undefined, undefined, ctx()),
    sim: (params: Record<string, unknown>) => tools.get("sim")!.execute("id", params, undefined, undefined, ctx()),
  };
}

export const simContexts = (f: ReturnType<typeof fakePi>) => f.sent.filter((s) => s.message.customType === "sim-context");
