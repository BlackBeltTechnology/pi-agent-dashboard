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
 *
 * See change: externalize-flows-and-subagents (D10 C6, C7).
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
