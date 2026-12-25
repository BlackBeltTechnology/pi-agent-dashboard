/**
 * Real-runtime craft session: one `Supervisor` over the pinned WebAssembly Blender, a fixture skills directory, and the
 * MCP tools called in-process. Shared by `craft-real.test.ts` and its budget file.
 *
 * See change: port-blender-craft-skills.
 */
import type { ScriptEntry } from "../../craft/manifest.js";
import { defaultSupervisorDeps, Supervisor } from "../../host/supervisor.js";
import { skillsWith } from "./craft-kit.js";
import { callTool, makeRoot, type ParsedTool, toolCtx } from "./fake-host-kit.js";
import { TEST_CACHE } from "./runtime.js";

export interface RealCraft {
  root: string;
  supervisor: Supervisor;
  call(name: string, args?: Record<string, unknown>): Promise<ParsedTool>;
  craft(script: string, args?: Record<string, unknown>): Promise<ParsedTool>;
}

const live: Supervisor[] = [];

export function realCraft(scripts: Record<string, [ScriptEntry, string]>): RealCraft {
  const env = { ...process.env, BLENDER_WASM_HOME: TEST_CACHE };
  const supervisor = new Supervisor(defaultSupervisorDeps(env, { env }));
  live.push(supervisor);
  const root = makeRoot();
  const ctx = { ...toolCtx(root, supervisor), craftSkillsDir: skillsWith(scripts) };
  const call: RealCraft["call"] = (name, args = {}) => callTool(name, args, ctx);
  return { root, supervisor, call, craft: (script, args = {}) => call("blender_craft", { skill: "demo", script, ...args }) };
}

export async function closeRealCraft(): Promise<void> {
  for (const s of live.splice(0)) await s.shutdown();
}
