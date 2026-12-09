import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";

/** Category-rows fixture (test-plan #E49): window 1,000,000, used 127,000. */
export const USAGE = { tokens: 127_000, contextWindow: 1_000_000 };

export function makeBreakdown(over: Partial<ContextBreakdownMessage> = {}): ContextBreakdownMessage {
  return {
    type: "context_breakdown",
    sessionId: "s1",
    measuredAt: Date.UTC(2026, 11, 8, 12, 41),
    chars: { systemPrompt: 36_400, tools: 125_600, projectContext: 17_200, skills: 50_800 },
    counts: { tools: 45, contextFiles: 3, skills: 130 },
    tools: [],
    contextFiles: [],
    skills: [],
    systemBlocks: [],
    ...over,
  };
}

export function toolList(n: number, chars = 400): ContextBreakdownMessage["tools"] {
  return Array.from({ length: n }, (_, i) => ({ name: `tool-${i}`, kind: "builtin" as const, chars: chars + i }));
}
export function skillList(n: number): ContextBreakdownMessage["skills"] {
  return Array.from({ length: n }, (_, i) => ({ name: `skill-${i}`, chars: 100 + i }));
}
