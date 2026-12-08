// Nested-call rig shared by the codemode contract suites: an `echo` tool and
// recording `tool_call`/`tool_result` chassis consumers, plus the codemode script
// that calls `echo` once.
// See change: context-manager-kernel (tasks 5.5, 5.5a).
import * as piCoding from "@earendil-works/pi-coding-agent";
import { bindConsumers } from "../../chassis.js";

// pi's published `index.d.ts` re-exports with `.ts` extensions (unresolvable under the
// root tsc): read the runtime factory off an untyped view, as agent-session.ts does.
const { createCodemodeExtension } = piCoding as unknown as { createCodemodeExtension: () => (pi: never) => void };

/** pi's real `codemode` tool as an extension factory (registered inactive; `tools: ["+codemode"]` activates it). */
export const codemodeFactory = (): ((pi: never) => void) => createCodemodeExtension();

export interface Seen {
  hook: "tool_call" | "tool_result";
  toolName: unknown;
  toolCallId: unknown;
  parentToolCallId: unknown;
}

/** Extension factory: an `echo` tool and recording `tool_call`/`tool_result` consumers bound at `session_start`. */
export const recordingRig = (seen: Seen[]) => (pi: never) => {
  const api = pi as unknown as {
    registerTool(def: Record<string, unknown>): void;
    on(event: string, fn: (ev: unknown, ctx: { sessionManager: object }) => void): void;
  };
  api.registerTool({
    name: "echo",
    label: "echo",
    description: "returns echo",
    parameters: { type: "object", properties: {} },
    async execute() {
      return { content: [{ type: "text", text: "echo" }], details: {} };
    },
  });
  const record =
    (hook: Seen["hook"]) =>
    (event: Record<string, unknown>): void => {
      seen.push({ hook, toolName: event.toolName, toolCallId: event.toolCallId, parentToolCallId: event.parentToolCallId });
    };
  api.on("session_start", (_ev, ctx) =>
    bindConsumers(ctx.sessionManager, "recorder", [
      { hook: "tool_call", order: 1, fn: record("tool_call") as never },
      { hook: "tool_result", order: 1, fn: record("tool_result") as never },
    ]),
  );
};

export const SCRIPT = "const r = await tools.echo({}); return r;";
