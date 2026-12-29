/**
 * Shared fixtures for the context-breakdown handler tests: a fake pi, a
 * recording `send`, and transcript builders.
 * See change: add-context-breakdown-view.
 */
import { type Mock, vi } from "vitest";
import { createContextBreakdownHandler, type ContextBreakdownHandlerDeps } from "../../bridge-handlers/context-breakdown.js";

export const a = (n: number, ch = "x") => ch.repeat(n);

export function makeTool(name: string, extra = ""): any {
  return { name, description: `desc ${name}${extra}`, parameters: { type: "object", properties: {} } };
}

export function sysMsg(over: { content?: string; sections?: Record<string, string | null>; tools?: any[]; toolsAdded?: any[]; toolsRemoved?: { name: string }[] } = {}): any {
  return {
    role: "system",
    content: over.content ?? "",
    ...(over.sections ? { sections: over.sections } : {}),
    ...(over.tools || over.toolsAdded ? { toolsAdded: over.tools ?? over.toolsAdded } : {}),
    ...(over.toolsRemoved ? { toolsRemoved: over.toolsRemoved } : {}),
    timestamp: 0,
  };
}

export const user = (text = "hi"): any => ({ role: "user", content: text, timestamp: 1 });
export const assistant = (text = "yo"): any => ({ role: "assistant", content: [{ type: "text", text }], timestamp: 2 });

export const SECTIONS = { preamble: a(1000), project_context: a(17200), skills: a(12000) };

export function makeHarness(opts: { tools?: any[]; allTools?: any[]; sessionId?: string; homedir?: string; overrides?: Partial<ContextBreakdownHandlerDeps> } = {}) {
  const sent: any[] = [];
  const log: Mock<(...args: any[]) => any> = vi.fn();
  const state = { sessionId: opts.sessionId ?? "S-A" };
  const handlers = new Map<string, ((e: any, c: any) => unknown)[]>();
  const pi = { on: (n: string, h: (e: any, c: any) => unknown) => { handlers.set(n, [...(handlers.get(n) ?? []), h]); } };
  const handler = createContextBreakdownHandler({
    getAllTools: () => opts.allTools ?? [],
    send: (m) => { sent.push(m); },
    log,
    homedir: opts.homedir ?? "/Users/robson",
    getSessionId: () => state.sessionId,
    now: () => 1234,
    ...opts.overrides,
  });
  handler.register(pi);
  const ctx: any = { model: { provider: "faux", id: "faux-1" } };
  const emit = (name: string, event: any, c: any = ctx) => (handlers.get(name) ?? []).map((h) => h(event, c));
  return {
    sent, log, state, handler, ctx, emit,
    request(messages: any[]) { return emit("context_with_system", { type: "context_with_system", messages })[0]; },
    sessionStart(sessionId: string, reason = "startup") { state.sessionId = sessionId; emit("session_start", { type: "session_start", reason }); },
  };
}
