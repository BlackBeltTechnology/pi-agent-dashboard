/**
 * Collapsed-row summary of the `kb_search` tool. Core ships none; the manifest's
 * `tool-renderer` claim names this function as `summary`.
 * See change: decouple-kb-plugin-core-hooks.
 */
export function kbSearchSummary(args?: Record<string, unknown>): string {
  return `kb_search ${String(args?.query ?? "")}`.trim();
}
