/**
 * Collapsed-row summaries of the flows plugin's claimed tools (`flow_write`, `flow_agents`).
 * Core ships none; each claim names its function as `summary`. Both keep the bare tool
 * name, so the collapsed rows read exactly as they did under the generic fallback.
 * See change: externalize-flows-and-subagents (D3).
 */
export function flowWriteSummary(_args?: Record<string, unknown>): string {
  return "flow_write";
}

export function flowAgentsSummary(_args?: Record<string, unknown>): string {
  return "flow_agents";
}
