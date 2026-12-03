/**
 * Collapsed-row summary of the `Agent` tool: `<subagent_type>: <description>`.
 * The manifest's `Agent` tool-renderer claim names it as `summary`; core ships no
 * `Agent` summary. Reads defensively (args may be partial while the call streams).
 * See change: externalize-flows-and-subagents (D3).
 */
export function agentSummary(args?: Record<string, unknown>): string {
  return `${args?.subagent_type ?? "Agent"}: ${String(args?.description ?? "")}`;
}
