// The skills hook bodies, shared by both hosts: the kernel chassis (kernel mode) and `skills/host.ts`
// (skills-only mode). Each body receives the session's kernel state (`disabled` in skills-only mode).
// Group 4: settings snapshot at session start, the pinned-block accessor, the forced-prompt line. Groups 5-7 add the tool, hint and status.
// See change: add-context-manager-skill-search (design D1, task 3.3).
import type { ActivationState } from "../state.js";
import { hintMessage } from "./hint.js";
import { logForcedOnce } from "./latch.js";
import { installSection } from "./section.js";
import { type PromptOptionsLike, releaseSession, type SkillsSession, sessionOf, startSession } from "./session.js";
import { skillsLogLine } from "./status.js";
import { SKILL_SEARCH, skillSearchDefinition, skillSearchParameters } from "./tool.js";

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

/** The slice of pi's `ExtensionAPI` the tool lifecycle uses. */
interface ToolPi {
  registerTool(def: unknown): void;
  getAllTools(): { name: string; parameters?: unknown }[];
  getActiveTools(): string[];
  setActiveTools(names: string[]): void;
}

/**
 * `skill_search` lifecycle (design D8), per session: enabled → registered once (pi activates it and enforces `--tools`
 * allowlists; never widened here), including after resume/reload; off → a `skill_search` restored from the transcript is
 * removed from the active set, only when present and not another extension's registration, so pending tools stay.
 */
function syncTool(pi: ToolPi, session: SkillsSession): void {
  if (session.settings.enabled) {
    if (session.toolRegistered) return;
    pi.registerTool(skillSearchDefinition());
    session.toolRegistered = true;
    return;
  }
  const active = pi.getActiveTools();
  if (!active.includes(SKILL_SEARCH)) return;
  const registered = pi.getAllTools().find((t) => t.name === SKILL_SEARCH);
  if (registered && registered.parameters !== skillSearchParameters) return; // another extension's tool of that name
  pi.setActiveTools(active.filter((n) => n !== SKILL_SEARCH));
}

/** `before_agent_start`: bind the run's options object, then install the pinned-block accessor unless a prompt is forced or an earlier handler set the section. */
function beforeAgentStart(pi: ToolPi, event: Record<string, unknown>, ctx: SkillsCtx, kernelState: SkillsKernelState): unknown {
  const session = sessionOf(ctx.sessionManager, ctx.cwd);
  syncTool(pi, session); // lazy first event when `session_start` was not seen
  if (!session.settings.enabled) return undefined;
  const opts = event.systemPromptOptions as PromptOptionsLike | undefined;
  if (!opts || typeof opts !== "object") return undefined;
  session.options = opts;
  if (opts.forceSystemPrompt !== undefined) {
    logForcedOnce(ctx.sessionManager, "[context-manager] prompt forced by an earlier handler; skills section not delivered");
    return undefined;
  }
  installSection(opts, session.settings.pinned);
  // One emitter per state: an `active` kernel builds the hint into its own message (injection.ts).
  return kernelState === "active" ? undefined : hintMessage(ctx.sessionManager, ctx.cwd, event);
}

/** The bodies for one pi instance. */
export function createSkillsBodies(piApi: unknown, _loadCwd: string): SkillsBodies {
  const pi = piApi as ToolPi;
  return {
    session_start: (_event, ctx) => syncTool(pi, startSession(ctx.sessionManager, ctx.cwd)),
    before_agent_start: (event, ctx, kernelState) => beforeAgentStart(pi, event, ctx, kernelState),
    turn_start: (_event, ctx) => {
      const session = sessionOf(ctx.sessionManager, ctx.cwd);
      if (session.logged) return; // once per session, at its first turn: after every before_agent_start handler of the run
      session.logged = true;
      const line = skillsLogLine(ctx.sessionManager, ctx.cwd);
      if (line) console.info(line);
    },
    session_shutdown: (_event, ctx) => releaseSession(ctx.sessionManager),
  };
}
