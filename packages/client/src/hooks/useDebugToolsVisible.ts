/**
 * Debug-tool classification. The deprecated `useDebugToolsVisible` hook is
 * gone; read `useDisplayPrefs(sessionId).debugTools` for visibility. The
 * localStorage key `show-debug-tools` is migrated on first hydration by
 * `useDisplayPrefsMigration`.
 *
 * See change: configurable-chat-display.
 */

/** Set of tool names considered "debug" — hidden by default. (The former
 *  pi-flows names were dead: pi-flows registers no such tools.)
 *  See change: update-flows-plugin (D8). */
export const DEBUG_TOOL_NAMES = new Set([
  "resources_discover",
]);

export function isDebugTool(toolName: string): boolean {
  return DEBUG_TOOL_NAMES.has(toolName);
}
