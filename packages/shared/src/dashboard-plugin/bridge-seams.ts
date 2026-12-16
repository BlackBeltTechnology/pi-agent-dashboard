/**
 * Generic bridge-process seams that name no plugin.
 *
 * - `ask_user` argument aliases: a plugin bridge registers `from` → `allowOther`
 *   so the core `ask_user` tool maps a producer's legacy boolean field. Process-
 *   global (`Symbol.for`) so registration order against the core bridge is
 *   irrelevant and a stale + current bridge generation share one set.
 * - Delegation guidance channel: a plugin bridge (e.g. roles) answers a probe
 *   with guideline bullets; the bridge that owns the delegation tool attaches
 *   them. Neither side names the other or the tool.
 * - Session-ready channel + inbound handler registry: a plugin bridge entry
 *   pushes its initial state when the session registered, and serves its own
 *   dashboard→bridge message types, without the main bridge naming it.
 *
 * See change: decouple-roles-plugin-bridge-wiring; externalize-flows-and-subagents (D10 C6, C7).
 */

const ALIAS_KEY = Symbol.for("pi-dashboard.askUserArgAliases");
/** The only canonical `ask_user` field an alias may target. */
export const ASK_USER_ALIAS_TARGET = "allowOther";
const ALIAS_NAME_RE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;

function store(): Set<string> {
  const g = globalThis as unknown as Record<symbol, Set<string> | undefined>;
  return (g[ALIAS_KEY] ??= new Set<string>());
}

/** Register `from` as an alias of `allowOther`. Invalid names are ignored (returns false). */
export function registerAskUserArgAlias(from: unknown, to: unknown = ASK_USER_ALIAS_TARGET): boolean {
  if (to !== ASK_USER_ALIAS_TARGET) return false;
  if (typeof from !== "string" || !ALIAS_NAME_RE.test(from) || from === ASK_USER_ALIAS_TARGET) return false;
  store().add(from);
  return true;
}

/** Registered alias names (aliases of `allowOther`). */
export function getAskUserArgAliases(): readonly string[] {
  return [...store()];
}

/** Test helper. */
export function clearAskUserArgAliases(): void {
  store().clear();
}

/**
 * Probe emitted on the pi event bus by the delegation-tool bridge before an
 * agent run; guidance bridges push bullets into `guidelines`.
 */
export const DELEGATION_GUIDANCE_CHANNEL = "dashboard:delegation-guidance";

export interface DelegationGuidanceProbe {
  guidelines?: string[];
}

/**
 * Pi event-bus channel the main bridge emits once per session, right after the
 * session registered with the dashboard server (payload: `{ sessionId }`). A
 * plugin bridge entry listens to push its initial state through
 * `dashboard:plugin-message`; the bridge names no plugin.
 */
export const DASHBOARD_SESSION_READY_CHANNEL = "dashboard:session-ready";

export interface DashboardSessionReadyEvent {
  sessionId: string;
}

/**
 * Inbound dashboard→bridge message types a plugin bridge entry owns. The main
 * bridge consults this registry for a message type no core branch handled, so a
 * plugin serves its own browser verbs without the bridge naming it. Process-
 * global (`Symbol.for`) so a stale + current bridge generation share one map;
 * the last registration of a type wins (a `/reload` re-activates the plugin).
 * A plugin registers only types it owns: the registry is consulted only for a
 * type none of the bridge's own dispatch branches handled, but before its
 * generic command handler — so reusing a command-handler type would pre-empt
 * it, and reusing a dispatch-branch type is never consulted. (A plugin bridge
 * entry runs in-process, so this is a correctness contract, not a trust boundary.)
 */
export type BridgeInboundHandler = (msg: Record<string, unknown>) => void;

const INBOUND_KEY = Symbol.for("pi-dashboard.bridgeInboundHandlers");

function inboundStore(): Map<string, BridgeInboundHandler> {
  const g = globalThis as unknown as Record<symbol, Map<string, BridgeInboundHandler> | undefined>;
  return (g[INBOUND_KEY] ??= new Map<string, BridgeInboundHandler>());
}

/** Register `handler` for inbound message `type`. Invalid arguments are ignored (returns false). */
export function registerBridgeInboundHandler(type: string, handler: BridgeInboundHandler): boolean {
  if (typeof type !== "string" || type.length === 0 || typeof handler !== "function") return false;
  inboundStore().set(type, handler);
  return true;
}

/** The handler a plugin registered for inbound message `type`, if any. */
export function getBridgeInboundHandler(type: unknown): BridgeInboundHandler | undefined {
  return typeof type === "string" ? inboundStore().get(type) : undefined;
}

/** Test helper. */
export function clearBridgeInboundHandlers(): void {
  inboundStore().clear();
}

/**
 * Slash-command names the dashboard handles natively with superior UX; the
 * bridge filters them from the command list sent to dashboard clients and from
 * extension-slash detection. A plugin bridge entry whose UI replaces a command
 * registers its name here. One process-global live Set (`Symbol.for`), so a
 * stale + current bridge generation agree.
 */
const NATIVE_COMMANDS_KEY = Symbol.for("pi-dashboard.dashboardNativeCommands");

/** The live set of dashboard-native command names (mutated by registrations). */
export function dashboardNativeCommandSet(): Set<string> {
  const g = globalThis as unknown as Record<symbol, Set<string> | undefined>;
  return (g[NATIVE_COMMANDS_KEY] ??= new Set<string>());
}

/** Mark `name` (no leading slash) as handled natively by the dashboard. Invalid names are ignored (returns false). */
export function registerDashboardNativeCommand(name: unknown): boolean {
  if (typeof name !== "string" || name.length === 0 || name.startsWith("/") || /\s/.test(name)) return false;
  dashboardNativeCommandSet().add(name);
  return true;
}
