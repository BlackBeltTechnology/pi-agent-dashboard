// The skills hook bodies, shared by both hosts: the kernel chassis (kernel mode) and `skills/host.ts`
// (skills-only mode). Each body receives the session's kernel state (`disabled` in skills-only mode).
// Group 4: settings snapshot at session start, the pinned-block accessor, the forced-prompt line. Groups 5-7 add the tool, hint and status.
// See change: add-context-manager-skill-search (design D1, task 3.3).
import type { ActivationState } from "../state.js";
import { logForcedOnce } from "./latch.js";
import { installSection } from "./section.js";
import { type PromptOptionsLike, releaseSession, sessionOf, startSession } from "./session.js";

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

/** `before_agent_start`: bind the run's options object, then install the pinned-block accessor unless a prompt is forced or an earlier handler set the section. */
function beforeAgentStart(event: Record<string, unknown>, ctx: SkillsCtx): void {
  const session = sessionOf(ctx.sessionManager, ctx.cwd);
  if (!session.settings.enabled) return;
  const opts = event.systemPromptOptions as PromptOptionsLike | undefined;
  if (!opts || typeof opts !== "object") return;
  session.options = opts;
  if (opts.forceSystemPrompt !== undefined) {
    logForcedOnce(ctx.sessionManager, "[context-manager] prompt forced by an earlier handler; skills section not delivered");
    return;
  }
  installSection(opts, session.settings.pinned);
}

/** The bodies for one pi instance. */
export function createSkillsBodies(_pi: unknown, _loadCwd: string): SkillsBodies {
  return {
    session_start: (_event, ctx) => void startSession(ctx.sessionManager, ctx.cwd),
    before_agent_start: (event, ctx) => beforeAgentStart(event, ctx),
    session_shutdown: (_event, ctx) => releaseSession(ctx.sessionManager),
  };
}
