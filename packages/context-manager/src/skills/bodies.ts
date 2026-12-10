// The skills hook bodies, shared by both hosts: the kernel chassis (kernel mode) and `skills/host.ts`
// (skills-only mode). Each body receives the session's kernel state (`disabled` in skills-only mode).
// Groups 4-7 of the change fill in the bodies; until then none is defined.
// See change: add-context-manager-skill-search (design D1, task 3.3).
import type { ActivationState } from "../state.js";

export const SKILLS_HOOKS = ["session_start", "before_agent_start", "turn_start", "session_shutdown"] as const;
export type SkillsHook = (typeof SKILLS_HOOKS)[number];

/** pi's per-hook context, as much as the skills bodies touch; typed loosely like the kernel's `KernelCtx`. */
export interface SkillsCtx {
  cwd: string;
  sessionManager: object;
  ui: { notify: (message: string, level?: string) => void };
}

/** Kernel state a body sees: `disabled` when the kernel is not loaded or off. */
export type SkillsKernelState = ActivationState;

export type SkillsBody = (event: Record<string, unknown>, ctx: SkillsCtx, kernelState: SkillsKernelState) => unknown | Promise<unknown>;
export type SkillsBodies = Partial<Record<SkillsHook, SkillsBody>>;

/** The bodies for one pi instance. */
export function createSkillsBodies(_pi: unknown, _loadCwd: string): SkillsBodies {
  return {};
}
