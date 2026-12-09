// Per-session activation state of the kernel: `disabled` | `refused` | `active`.
//   - computed in `session_start` (flag for `ctx.cwd`, then overlap by identity),
//     or lazily on the session's first event when `session_start` never ran;
//   - only degrades: `active` → `refused`, through overlap detection at a turn
//     epoch (bumped at `before_agent_start` / `turn_start`); never back to `active`;
//   - the kernel's tools and the consumer tools handed over through `extension-points.ts`
//     (`registerTool`) share one lifecycle: they are registered only when `active`: in `session_start`, or on the
//     lazy first computation when `session_start` never ran (an SDK child created without
//     `bindExtensions`; pi accepts `registerTool` there and the tool is in that run's
//     loadout). Refusal removes those that are still the kernel's own (by recorded identity, not by name) from the active set.
// `ownsTool(name)` compares the current `getAllTools()` entry for `name` with the
// `{source, path}` recorded right after the kernel registered it (reference
// equality on the `parameters` object); no package name is matched.
// See change: context-manager-kernel (tasks 3.6, 4.4); context-manager-blackhole-fork (task 2.10).
import { resolveEnabled } from "./config.js";
import { consumerTools } from "./extension-points.js";
import { findOverlap, type IdentityCache, type Overlap, sharedIdentityCache, type ToolInfoLike } from "./identity.js";
import { contextToolDefinitions } from "./tools.js";

export type { ToolInfoLike } from "./identity.js";

export type ActivationState = "disabled" | "refused" | "active";

/** The slice of pi's `ExtensionAPI` the state uses. */
export interface KernelPi {
  getAllTools(): ToolInfoLike[];
  getActiveTools(): string[];
  setActiveTools(names: string[]): void;
  registerTool(def: { name: string; parameters: unknown; [key: string]: unknown }): void;
}

/** The slice of pi's `ExtensionContext` the state uses. */
export interface KernelCtx {
  cwd: string;
  sessionManager: object;
  ui: { notify(message: string, level?: string): void };
}

export interface KernelStateOptions {
  /** Flag for a cwd; default: the layered resolution of `config.ts`. */
  resolveFlag?: (cwd: string) => boolean;
  /** Identity-resolution cache; default: the process-wide one. */
  cache?: IdentityCache;
}

interface Session {
  state: ActivationState;
  /** Turn-epoch counter and the key of the epoch last checked. */
  epoch: number;
  epochKey: object | undefined;
  refusal: Overlap | undefined;
  /** Kernel and consumer tool name → `{source, path}` recorded right after `registerTool`. */
  own: Map<string, { source?: string; path?: string }>;
  pi: KernelPi;
  cache: IdentityCache;
}

const sessions = new WeakMap<object, Session>();
/** The state last reported per session (K11): a state is logged once per session and kept across a reload of the same session; a change is reported again. */
const reported = new WeakMap<object, ActivationState>();

/** The state line with its reason/evidence (`info`: a healthy state is not a warning). */
function logState(sessionManager: object, state: ActivationState, line: string): void {
  if (reported.get(sessionManager) === state) return;
  reported.set(sessionManager, state);
  console.info(`[context-manager] state: ${state} (${line})`);
}

/** State of a session, keyed by its `ctx.sessionManager`; undefined before it is computed. */
export const getSessionState = (sessionManager: object): ActivationState | undefined => sessions.get(sessionManager)?.state;

/** The refusal of a session: the old package and tool source that caused it. */
export const getSessionRefusal = (sessionManager: object): Overlap | undefined => sessions.get(sessionManager)?.refusal;

/** True when the current registration of `name` in `s` is the kernel's own, recorded right after it registered it. */
function ownsIn(s: Session, name: string): boolean {
  const own = s.own.get(name);
  if (!own) return false;
  const current = s.pi.getAllTools().find((t) => t.name === name)?.sourceInfo;
  return current?.source === own.source && current?.path === own.path;
}

/** True when the current registration of `name` is the kernel's own, recorded at `session_start`. */
export function ownsTool(sessionManager: object, name: string): boolean {
  const s = sessions.get(sessionManager);
  return s !== undefined && ownsIn(s, name);
}

/** `active` → `refused` when an old package's tool is registered. A new epoch key is checked once. */
function advance(s: Session, ctx: KernelCtx, epochKey: object | undefined): ActivationState {
  if (s.state !== "active" || epochKey === undefined || s.epochKey === epochKey) return s.state;
  s.epochKey = epochKey;
  s.epoch += 1;
  const overlap = findOverlap(s.pi.getAllTools(), s.cache);
  if (overlap) refuse(s, ctx, overlap, true);
  return s.state;
}

/** `active` → `refused` at an epoch (`transition`, logged once) or refused at the session's start (its state line, once per session). */
function refuse(s: Session, ctx: KernelCtx, overlap: Overlap, transition = false): void {
  s.state = "refused";
  s.refusal = overlap;
  const active = s.pi.getActiveTools();
  const kept = active.filter((name) => !(s.own.has(name) && ownsIn(s, name))); // a same-named tool of another extension stays
  if (kept.length !== active.length) s.pi.setActiveTools(kept);
  const where = overlap.path ? ` (${overlap.path})` : "";
  if (reported.get(ctx.sessionManager) === "refused") return; // a reload of a session already reported refused
  reported.set(ctx.sessionManager, "refused");
  const message = `state: ${transition ? "active → refused" : "refused"}: tool "${overlap.tool}" from ${overlap.source}${where} belongs to ${overlap.pkg}; the context manager steps aside`;
  console.warn(`[context-manager] ${message}`);
  ctx.ui.notify(`[context-manager] ${message}`, "warning");
}

/** Register the kernel's tools and the consumer tools, activate them if missing, and record each registration identity. */
function registerTools(s: Session): void {
  for (const def of [...contextToolDefinitions(), ...consumerTools().map((t) => t.def)]) {
    s.pi.registerTool(def);
    const entry = s.pi.getAllTools().find((t) => t.name === def.name && t.parameters === def.parameters);
    if (entry?.sourceInfo) s.own.set(def.name, { source: entry.sourceInfo.source, path: entry.sourceInfo.path });
    const active = s.pi.getActiveTools();
    if (!active.includes(def.name)) s.pi.setActiveTools([...active, def.name]);
  }
}

/**
 * The shared check: the session's state, advancing the turn epoch when `epochKey`
 * is new. Any handler may call it; the first to reach an epoch does the work.
 * Undefined while no session state exists (the kernel's own handlers compute it lazily).
 */
export function resolveState(ctx: KernelCtx, epochKey?: object): ActivationState | undefined {
  const s = sessions.get(ctx.sessionManager);
  return s ? advance(s, ctx, epochKey) : undefined;
}

export function createKernelState(pi: KernelPi, options: KernelStateOptions = {}) {
  const resolveFlag = options.resolveFlag ?? resolveEnabled;
  const cache = options.cache ?? sharedIdentityCache;

  /** Compute a session's state from scratch; replaces any earlier record (a new session start). */
  function compute(ctx: KernelCtx): Session {
    const s: Session = { state: "disabled", epoch: 0, epochKey: undefined, refusal: undefined, own: new Map(), pi, cache };
    sessions.set(ctx.sessionManager, s);
    if (!resolveFlag(ctx.cwd)) {
      logState(ctx.sessionManager, "disabled", `flag off for ${ctx.cwd}`);
      return s;
    }
    const overlap = findOverlap(pi.getAllTools(), cache);
    if (overlap) {
      refuse(s, ctx, overlap);
      return s;
    }
    s.state = "active";
    registerTools(s);
    logState(ctx.sessionManager, "active", `flag on for ${ctx.cwd}, no old context package registered`);
    return s;
  }

  return {
    /** `session_start`: compute the state for `ctx.cwd`; register the tools only when `active`. */
    start: (ctx: KernelCtx): ActivationState => compute(ctx).state,

    /** Any later event: lazy first computation (tools registered when `active`, as in `start`), then the epoch check. */
    resolveState(ctx: KernelCtx, epochKey?: object): ActivationState {
      const s = sessions.get(ctx.sessionManager);
      if (s) return advance(s, ctx, epochKey);
      const lazy = compute(ctx);
      lazy.epochKey = epochKey; // the computation above was this epoch's check
      return lazy.state;
    },

    /** True when the current registration of `name` is the kernel's own. */
    ownsTool: (ctx: KernelCtx, name: string): boolean => ownsTool(ctx.sessionManager, name),
  };
}
