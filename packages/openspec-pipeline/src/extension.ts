/**
 * pi extension: holds agents to one ticked task per tool call in an OpenSpec change's `tasks.md`.
 *
 *   tool_call          → refuse a visible bulk tick, or a tick combined with `git commit`
 *   tool_result        → compare the files before and after; report what could not be foreseen
 *   tool_execution_end → close the call (also fired for blocked and aborted calls)
 *
 * It never writes `tasks.md`, and any internal error lets the call through. Structural types only,
 * so the package needs neither pi nor the dashboard. See change: guard-task-ticks.
 */
import { countTicks, inspectCall, readText } from "./tick-guard.ts";

interface ToolEvent {
  toolName?: unknown;
  toolCallId?: unknown;
  input?: unknown;
  content?: unknown;
  structuredContent?: unknown;
}
type Handler = (event: ToolEvent, ctx: { cwd: string }) => unknown;
interface PiLike {
  on(event: "tool_call" | "tool_result" | "tool_execution_end", handler: Handler): void;
}

interface OpenCall {
  /** Text of each watched file when the call started. */
  before: Map<string, string>;
  /** Files another call also worked on meanwhile: their ticks cannot be attributed. */
  shared: Set<string>;
  commits: boolean;
  foreign: boolean;
}

/** A throw in a `tool_call` handler would block the call, so nothing may escape. */
const failOpen =
  (handler: Handler): Handler =>
  (event, ctx) => {
    try {
      return handler(event, ctx);
    } catch {
      return undefined;
    }
  };

export default function taskTickGuard(pi: PiLike): void {
  const calls = new Map<unknown, OpenCall>();

  const track = (id: unknown, call: OpenCall): void => {
    for (const other of calls.values()) {
      for (const file of call.before.keys()) {
        if (!other.before.has(file)) continue;
        other.shared.add(file);
        call.shared.add(file);
      }
    }
    calls.set(id, call);
  };

  pi.on(
    "tool_call",
    failOpen((event, ctx) => {
      const seen = inspectCall(String(event.toolName), event.input, ctx.cwd);
      if (!seen) return undefined;
      if (seen.refuse !== null) return { block: true, reason: seen.refuse };
      const before = new Map(seen.files.flatMap((f): [string, string][] => {
        const text = readText(f);
        return text === null ? [] : [[f, text]];
      }));
      if (before.size) track(event.toolCallId, { before, shared: new Set(), commits: seen.commits, foreign: seen.foreign });
      return undefined;
    }),
  );

  pi.on(
    "tool_result",
    failOpen((event) => {
      const call = calls.get(event.toolCallId);
      if (!call || call.foreign) return undefined;
      const ticks = [...call.before].flatMap(([file, text]) => (call.shared.has(file) ? [] : countTicks(text, readText(file) ?? "")));
      if (ticks.length < (call.commits ? 1 : 2)) return undefined;
      const text =
        `[task tick guard] During this call ${ticks.length} task(s) became done (${ticks.join(", ")})` +
        `${call.commits ? " and it also ran `git commit`" : ""}. Nothing was reverted. ` +
        "From now on tick each task in its own call, right after it is verified, and commit in a separate call.";
      return {
        content: [...(Array.isArray(event.content) ? event.content : []), { type: "text", text }],
        // pi drops the structured copy when only `content` is returned.
        ...(event.structuredContent === undefined ? {} : { structuredContent: event.structuredContent }),
      };
    }),
  );

  pi.on(
    "tool_execution_end",
    failOpen((event) => void calls.delete(event.toolCallId)),
  );
}
