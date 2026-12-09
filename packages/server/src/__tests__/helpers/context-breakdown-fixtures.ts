/**
 * Fixtures for the context-breakdown server tests: a minimal valid frame and
 * a generator that serializes to an exact UTF-8 byte size.
 * See change: add-context-breakdown-view.
 */
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

export const tool = (name: string, chars = 1) => ({ name, kind: "sdk" as const, chars });

export function mkBreakdown(
  sessionId: string,
  over: Record<string, unknown> = {},
): ContextBreakdownMessage {
  const tools = (over.tools as ReturnType<typeof tool>[] | undefined) ?? [tool("read", 10)];
  return {
    type: "context_breakdown",
    sessionId,
    measuredAt: 1000,
    chars: { systemPrompt: 1, tools: 2, projectContext: 3, skills: 4 },
    counts: { tools: tools.length, contextFiles: 0, skills: 0 },
    tools,
    contextFiles: [],
    skills: [],
    systemBlocks: [],
    ...over,
  } as ContextBreakdownMessage;
}

export const bytesOf = (m: unknown) => Buffer.byteLength(JSON.stringify(m), "utf8");

/** A valid-shape frame whose JSON is exactly `target` UTF-8 bytes; `fill` is the padding char. */
export function frameOfBytes(sessionId: string, target: number, fill = "a", measuredAt = 1000): ContextBreakdownMessage {
  const per = Buffer.byteLength(fill, "utf8");
  const tools: ReturnType<typeof tool>[] = [];
  const build = (last: string) => mkBreakdown(sessionId, { measuredAt, tools: [...tools, tool(last)] });
  let m = build("x");
  let delta = target - bytesOf(m);
  while (delta > 199) {
    const len = Math.min(200, Math.floor((delta - 60) / per));
    tools.push(tool(fill.repeat(len)));
    m = build("x");
    delta = target - bytesOf(m);
  }
  m = build("x".repeat(1 + delta));
  if (bytesOf(m) !== target) throw new Error(`frameOfBytes: got ${bytesOf(m)} want ${target}`);
  return m;
}
