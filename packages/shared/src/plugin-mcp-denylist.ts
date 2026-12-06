/**
 * Plugin-declared MCP denylist entries (manifest `mcpDenylist`): own
 * `/api/plugins/<id>/` prefix only, non-empty reason. Filled by the plugin
 * loader for every plugin whose server entry activates; read by the MCP
 * server plugin next to its static denylist. A denylist only ever HIDES
 * routes, so a plugin cannot widen the MCP surface through it.
 * See change: externalize-flows-and-subagents (C8).
 */
import { isUnderPluginPrefix } from "./route-tiers.js";

export interface PluginMcpDenylistRow {
  /** Route path (exact) or path prefix (trailing `/`). */
  pattern: string;
  reason: string;
}

const PLUGIN_DENYLIST = new Map<string, PluginMcpDenylistRow[]>();

/** Register one plugin's entries (replacing its earlier ones); invalid rows are returned as rejected. */
export function registerPluginMcpDenylist(
  pluginId: string,
  rows: readonly PluginMcpDenylistRow[],
): { accepted: number; rejected: PluginMcpDenylistRow[] } {
  const ok: PluginMcpDenylistRow[] = [];
  const rejected: PluginMcpDenylistRow[] = [];
  for (const row of rows) {
    const reason = typeof row?.reason === "string" ? row.reason.trim() : "";
    if (isUnderPluginPrefix(pluginId, row?.pattern, { allowBare: true }) && reason !== "") ok.push({ pattern: row.pattern, reason });
    else rejected.push(row);
  }
  if (ok.length > 0) PLUGIN_DENYLIST.set(pluginId, ok);
  else PLUGIN_DENYLIST.delete(pluginId);
  return { accepted: ok.length, rejected };
}

export function unregisterPluginMcpDenylist(pluginId: string): void {
  PLUGIN_DENYLIST.delete(pluginId);
}

export function clearPluginMcpDenylist(): void {
  PLUGIN_DENYLIST.clear();
}

/** Every registered plugin-declared entry. */
export function listPluginMcpDenylist(): PluginMcpDenylistRow[] {
  return [...PLUGIN_DENYLIST.values()].flat();
}
