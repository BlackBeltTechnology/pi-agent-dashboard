/**
 * Manifest-declared registry rows (`routeTiers`, `mcpDenylist`, `mcpTools`) of every
 * WORKSPACE plugin, read from disk without loading anything. Deterministic
 * (workspace source only, no pi-package or installed plugins), so generated
 * artefacts such as the MCP tool table do not depend on loaded-plugin state.
 * See change: externalize-flows-and-subagents (C1, C8).
 */
import type { PluginMcpDenylistEntry, PluginMcpTool } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/manifest-types.js";
import { ROUTE_TIERS, type RouteTierEntry } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import { discoverPlugins } from "./loader.js";

export interface WorkspaceDeclarations {
  routeTiers: RouteTierEntry[];
  mcpDenylist: PluginMcpDenylistEntry[];
  /** Plugin-declared MCP tools (manifest `mcpTools`), tagged with their owner. */
  mcpTools: Array<PluginMcpTool & { pluginId: string }>;
}

/** Aggregate the validated declarations of every plugin under `<repoRoot>/packages`. */
export function readWorkspaceDeclarations(repoRoot: string): WorkspaceDeclarations {
  const out: WorkspaceDeclarations = { routeTiers: [], mcpDenylist: [], mcpTools: [] };
  for (const plugin of discoverPlugins(repoRoot)) {
    out.routeTiers.push(...(plugin.manifest.routeTiers ?? []));
    out.mcpDenylist.push(...(plugin.manifest.mcpDenylist ?? []));
    out.mcpTools.push(...(plugin.manifest.mcpTools ?? []).map((t) => ({ ...t, pluginId: plugin.manifest.id })));
  }
  return out;
}

/**
 * A `routeTier` lookup over the static core table plus the workspace manifests'
 * declared rows. A core row always wins (a plugin never loosens or overrides
 * it); a route in neither stays `operate` (fail closed). Reads no loader state.
 */
export function workspaceRouteTier(repoRoot: string): (method: string, path: string) => Tier {
  const core = new Map<string, Tier>(ROUTE_TIERS.map((r) => [`${r.method} ${r.path}`, r.tier]));
  const declared = new Map<string, Tier>(readWorkspaceDeclarations(repoRoot).routeTiers.map((r) => [`${r.method.toUpperCase()} ${r.path}`, r.tier]));
  return (method, path) => {
    const key = `${method.toUpperCase()} ${path}`;
    return core.get(key) ?? declared.get(key) ?? "operate";
  };
}
