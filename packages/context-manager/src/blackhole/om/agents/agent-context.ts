// Forked from pi-blackhole v0.5.20 src/om/agents/agent-context.ts (MIT, © 2026 k0valik).
/**
 * `AgentContext` builder for the OM agent loops.
 *
 * Pi >= 0.87 carries the system prompt as a leading transcript system message
 * (`createInitialSystemMessage`); a `system`-role entry in `messages` is the
 * only carrier. The fork's floor is pi 1.11.0, so the upstream capability probe
 * and the legacy `AgentContext.systemPrompt` branch (Pi <= 0.86) are removed
 * (design B9). See change: context-manager-blackhole-fork (task 3.5).
 */
import type { AgentContext, AgentTool } from "@earendil-works/pi-agent-core";
import type { SystemMessage, Tool } from "@earendil-works/pi-ai";
import * as piAi from "@earendil-works/pi-ai";

/** The pi-ai transcript helpers (present from Pi 0.87 on). */
interface TranscriptSupport {
  createInitialSystemMessage: (
    systemPrompt: string | undefined,
    tools: Tool[] | undefined,
  ) => SystemMessage | undefined;
  toToolDeclaration: (tool: Tool) => Tool;
}

const hostTranscript = piAi as unknown as TranscriptSupport;

/** Context carrying the prompt as a leading transcript system message. */
export function buildTranscriptAgentContext(
  systemPrompt: string,
  tools: AgentTool<any>[],
): AgentContext {
  const declarations = tools.map((tool) => hostTranscript.toToolDeclaration(tool));
  const initial = hostTranscript.createInitialSystemMessage(systemPrompt, declarations);
  return { messages: initial ? [initial] : [], tools };
}

/** Build the `AgentContext` for the OM agent loops. */
export function buildAgentContext(systemPrompt: string, tools: AgentTool<any>[]): AgentContext {
  return buildTranscriptAgentContext(systemPrompt, tools);
}
