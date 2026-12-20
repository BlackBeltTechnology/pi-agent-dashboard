/**
 * Test driver: the `list_roles` / `update_roles` tools as a pi session gets
 * them — registered by the REAL roles plugin bridge entry (`activate(pi)`),
 * with the session registry delivered by a `session_start` lifecycle event
 * (omit `registry` = no `session_start` yet = unhydrated). Also returns every
 * registered tool name. See change: extract-roles-from-core (P7).
 */
import activateRolesBridge from "../../bridge/index.js";

export interface DrivenTool {
  name: string;
  parameters: unknown;
  execute: (...args: unknown[]) => Promise<any>;
}

export function pluginRoleTools(registry?: unknown): Map<string, DrivenTool> {
  const tools = new Map<string, DrivenTool>();
  const lifecycle = new Map<string, Array<(event: unknown, ctx: unknown) => unknown>>();
  const pi = {
    events: { on: () => () => {}, emit: () => {} },
    on: (name: string, fn: (event: unknown, ctx: unknown) => unknown) =>
      lifecycle.set(name, [...(lifecycle.get(name) ?? []), fn]),
    registerTool: (tool: DrivenTool) => tools.set(tool.name, tool),
  };
  activateRolesBridge(pi);
  if (registry !== undefined) {
    for (const fn of lifecycle.get("session_start") ?? []) fn({ type: "session_start", reason: "startup" }, { modelRegistry: registry });
  }
  return tools;
}
