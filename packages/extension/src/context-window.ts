/**
 * Resolve the real context window of a session's model from pi.
 *
 * Pure function of ONE ctx. Order (first positive finite value wins):
 *   1. `ctx.getContextUsage()?.contextWindow` — pi's limits model; covers routed
 *      and virtual models (0 before a virtual model's first response is skipped)
 *   2. `ctx.modelRegistry.find(provider, id)?.contextWindow`
 *   3. `ctx.model?.contextWindow`
 * Exceptions (stale ctx getters) are swallowed; nothing valid → `undefined`.
 *
 * The bridge sends pi's *effective* window even when pi derived it from a
 * provider default: pi compacts against it, so it is the session's truth.
 *
 * See change: authoritative-context-window (design D1).
 */

/** The slice of pi's `ExtensionContext` the resolver reads (every member may be absent or throw). */
export interface ContextWindowCtx {
  model?: { provider?: string; id?: string; contextWindow?: unknown };
  getContextUsage?: () => { contextWindow?: unknown } | undefined;
  modelRegistry?: { find?: (provider: string, id: string) => { contextWindow?: unknown } | undefined };
}

function positive(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
}

export function resolveBridgeContextWindow(ctx: ContextWindowCtx | undefined): number | undefined {
  if (!ctx) return undefined;
  try {
    const w = positive(ctx.getContextUsage?.()?.contextWindow);
    if (w !== undefined) return w;
  } catch { /* stale ctx */ }
  try {
    const m = ctx.model;
    if (m?.provider && m?.id) {
      const w = positive(ctx.modelRegistry?.find?.(m.provider, m.id)?.contextWindow);
      if (w !== undefined) return w;
    }
  } catch { /* stale ctx */ }
  try {
    return positive(ctx.model?.contextWindow);
  } catch {
    return undefined;
  }
}

/** `provider/id` of the ctx's model, or `undefined` (stale ctx or no model). */
export function ctxModelString(ctx: ContextWindowCtx | undefined): string | undefined {
  try {
    const m = ctx?.model;
    return m?.provider && m?.id ? `${m.provider}/${m.id}` : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Spreadable `contextWindow` field for a register / model_update beside `model`: the key is absent
 * when there is no model or no valid window.
 */
export function contextWindowField(ctx: ContextWindowCtx | undefined, model: string | undefined): { contextWindow?: number } {
  const contextWindow = model ? resolveBridgeContextWindow(ctx) : undefined;
  return contextWindow !== undefined ? { contextWindow } : {};
}
