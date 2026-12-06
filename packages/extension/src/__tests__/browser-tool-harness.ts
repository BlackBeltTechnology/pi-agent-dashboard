/**
 * Shared glue for the `browser` tool L1 tests: a recording `pi`, an exec stub
 * and a tool-context factory. See change: add-dashboard-browser-tool.
 */
import { vi } from "vitest";
import { type BrowserToolDeps, registerBrowserTool, sessionName } from "../browser-tool.js";

export interface ExecReply {
  code?: number;
  stdout?: string;
  stderr?: string;
  killed?: boolean;
}
export type ExecImpl = (argv: string[], options: { signal?: AbortSignal; timeout?: number }) => unknown;

export const STATE_KEY = Symbol.for("pi-dashboard.browser-tool");
export const resetBrowserState = (): void => {
  delete (globalThis as unknown as Record<symbol, unknown>)[STATE_KEY];
};

export interface ToolResultLike {
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  details: Record<string, unknown>;
  isError?: boolean;
}

export interface Harness {
  pi: Record<string, unknown>;
  /** Every `agent-browser` invocation's argv. */
  calls: string[][];
  handlers: Map<string, (event: unknown, ctx: unknown) => unknown>;
  tool: { name: string; parameters: unknown; description: string; execute: (...a: unknown[]) => Promise<ToolResultLike>; renderCall: (...a: unknown[]) => unknown; renderResult: (...a: unknown[]) => unknown } | undefined;
  run: (command: string, opts?: { sid?: string; signal?: AbortSignal }) => Promise<ToolResultLike>;
  shutdown: (reason: string, sid?: string) => Promise<void>;
  start: (ctx?: unknown) => unknown;
  exec: ReturnType<typeof vi.fn>;
  getAllTools: ReturnType<typeof vi.fn>;
  text: (r: ToolResultLike) => string;
}

export function ctxFor(sid: string): unknown {
  return { sessionManager: { getSessionId: () => sid }, ui: { notify: vi.fn() } };
}

export const SID = "0190a000-0000-7000-8000-000000000001";
export const OWN = sessionName(SID);

export function makeHarness(impl?: ExecImpl, deps: BrowserToolDeps = {}, autoStart = true): Harness {
  const calls: string[][] = [];
  const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
  let tool: Harness["tool"];
  const exec = vi.fn(async (command: string, argv: string[], options: { signal?: AbortSignal; timeout?: number } = {}) => {
    if (command !== "agent-browser") throw new Error(`unexpected command ${command}`);
    calls.push(argv);
    const custom = (impl ? await impl(argv, options) : undefined) as ExecReply | undefined;
    if (custom) return { code: 0, stdout: "", stderr: "", killed: false, truncated: false, ...custom };
    if (argv[0] === "--version") return { code: 0, stdout: "0.41.2\n", stderr: "", killed: false, truncated: false };
    return { code: 0, stdout: "ok", stderr: "", killed: false, truncated: false };
  });
  const getAllTools = vi.fn(() => [] as Array<{ name: string; sourceInfo?: { path?: string; source?: string } }>);
  const pi = {
    exec,
    getAllTools,
    registerTool: (t: Harness["tool"]) => {
      tool = t;
    },
    on: (name: string, h: (event: unknown, ctx: unknown) => unknown) => {
      handlers.set(name, h);
    },
  };
  registerBrowserTool(pi as never, { platform: "linux", env: {}, ...deps });
  const h: Harness = {
    pi,
    calls,
    handlers,
    get tool() {
      return tool;
    },
    exec,
    getAllTools,
    run: (command, opts = {}) => (tool as NonNullable<typeof tool>).execute("id", { command }, opts.signal, undefined, ctxFor(opts.sid ?? SID)),
    shutdown: async (reason, sid = SID) => {
      await handlers.get("session_shutdown")?.({ type: "session_shutdown", reason }, ctxFor(sid));
    },
    start: (ctx = ctxFor(SID)) => handlers.get("session_start")?.({ type: "session_start" }, ctx),
    text: (r) => r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n"),
  };
  if (autoStart) h.start();
  return h;
}
