// Kernel extension points a consumer (the blackhole fork) uses at load time (B3):
//   - `registerTool(owner, def)`: hand a tool to the kernel's K1 lifecycle. The kernel
//     registers it at `session_start` only when the session is `active` (state.ts), re-adds it
//     to the active tools on resume and removes it on `active` → `refused`. A name is owned by
//     one owner; the kernel's own tool names are reserved.
//   - `registerSubcommand(owner, name, handler)`: a `/context <name> [args]` subcommand the
//     kernel dispatches in `active` sessions (extension.ts); any other state prints the state.
//     A name is registered once; `status` belongs to the kernel.
// Both are process-wide and idempotent per owner: the same owner registering the same name
// again (a `/reload` re-running its factory) replaces its earlier registration. A different
// owner is refused (`false`) with one `[context-manager]` warning naming both owners.
// This module imports nothing at run time (no cycle with state.ts / extension.ts).
// See change: context-manager-blackhole-fork (task 2.10).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** A tool definition handed to the kernel: pi's `registerTool` argument. */
export interface ConsumerToolDefinition {
  name: string;
  parameters: unknown;
  [key: string]: unknown;
}

/**
 * pi's `ExtensionCommandContext`, derived from `registerCommand` so no extra name is imported: the root
 * program types this module through `packages/extension/src/pi-env.d.ts` (a minimal ambient copy), where
 * the derived type is `any`; the package program (`tsc -p packages/context-manager`) sees the real one.
 */
export type SubcommandContext = Parameters<Parameters<ExtensionAPI["registerCommand"]>[1]["handler"]>[1];
/** `/context <name> [args]`: `args` is the text after the name (trimmed); `ctx` pi's command context. */
export type SubcommandHandler = (args: string, ctx: SubcommandContext) => void | Promise<void>;

/** The owner of the kernel's own names (`context_search`, `context_get`, `status`). */
const KERNEL_OWNER = "kernel";

const tools = new Map<string, { owner: string; def: ConsumerToolDefinition }>();
const subcommands = new Map<string, { owner: string; handler: SubcommandHandler }>();
/** Refusals already warned about (`kind:name:owner`), so a repeated attempt warns once. */
const warned = new Set<string>();

/** The kernel's own tool names (the two `contextToolDefinitions()` in tools.ts; a test pins that they agree): reserved. */
export const KERNEL_TOOL_NAMES: readonly string[] = ["context_search", "context_get"];

/** Tool names reserved by the skills feature (`skills/tool.ts` `SKILL_SEARCH`; a test pins that they agree). Consulted next to `KERNEL_TOOL_NAMES`, which stays unchanged. */
export const SKILLS_TOOL_NAMES: readonly string[] = ["skill_search"];

function refuse(kind: "tool" | "subcommand", name: string, incumbent: string, owner: string): false {
  const key = `${kind}:${name}:${owner}`;
  if (!warned.has(key)) {
    warned.add(key);
    console.warn(`[context-manager] ${kind} "${name}" already registered by ${incumbent}; registration by ${owner} refused`);
  }
  return false;
}

function refuseName(name: string, owner: string): false {
  const key = `subcommand-name:${name}:${owner}`;
  if (!warned.has(key)) {
    warned.add(key);
    console.warn(`[context-manager] subcommand name ${JSON.stringify(name)} by ${owner} refused: use lowercase letters, digits and "-", starting with a letter`);
  }
  return false;
}

/** Register (or, for the same owner, replace) a consumer tool. `false` when the name is taken by another owner or the kernel. */
export function registerTool(owner: string, def: ConsumerToolDefinition): boolean {
  if (KERNEL_TOOL_NAMES.includes(def.name)) return refuse("tool", def.name, KERNEL_OWNER, owner);
  if (SKILLS_TOOL_NAMES.includes(def.name)) return refuse("tool", def.name, "the skills feature", owner);
  const held = tools.get(def.name);
  if (held && held.owner !== owner) return refuse("tool", def.name, held.owner, owner);
  tools.set(def.name, { owner, def });
  return true;
}

/** Register (or, for the same owner, replace) a `/context <name>` subcommand. `false` when the name is taken by another owner or the kernel. */
export function registerSubcommand(owner: string, name: string, handler: SubcommandHandler): boolean {
  // `/context` dispatches on the first whitespace-separated token as typed, so a name that is empty, holds
  // whitespace or is not lowercase could never be reached (or would shadow a lowercase sibling).
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return refuseName(name, owner);
  if (name === "status") return refuse("subcommand", name, KERNEL_OWNER, owner);
  const held = subcommands.get(name);
  if (held && held.owner !== owner) return refuse("subcommand", name, held.owner, owner);
  subcommands.set(name, { owner, handler });
  return true;
}

/** The consumer tools, in registration order (read by the kernel at `session_start`). */
export const consumerTools = (): { owner: string; def: ConsumerToolDefinition }[] => [...tools.values()];

/** The handler of `/context <name>`, if a consumer registered one. */
export const getSubcommand = (name: string): SubcommandHandler | undefined => subcommands.get(name)?.handler;

/** Registered subcommand names, kernel's `status` first, for the usage line. */
export const subcommandNames = (): string[] => ["status", ...subcommands.keys()];

/** Drop everything `owner` registered (tools and subcommands). */
export function unregisterOwner(owner: string): void {
  for (const [name, v] of tools) if (v.owner === owner) tools.delete(name);
  for (const [name, v] of subcommands) if (v.owner === owner) subcommands.delete(name);
}

/** Forget every registration and warning; for tests. */
export function resetExtensionPoints(): void {
  tools.clear();
  subcommands.clear();
  warned.clear();
}
