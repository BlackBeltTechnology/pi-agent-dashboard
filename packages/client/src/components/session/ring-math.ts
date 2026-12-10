/**
 * Pure context-ring maths shared by `ContextRing`, the popover and the drawer
 * (kept out of `ContextRing.tsx` so the popover can import it without a cycle).
 *
 * See changes: reorganize-session-header, add-context-breakdown-view.
 */
export interface ContextUsageValue {
  tokens: number | null;
  contextWindow: number;
}

export type RingTier = "neutral" | "blue" | "green" | "orange" | "red";

/** Rounded percentage, capped at 100; null when usage is unknown. */
export function contextPercent(usage: ContextUsageValue | undefined | null): number | null {
  if (!usage || usage.tokens == null || !(usage.contextWindow > 0)) return null;
  return Math.min(100, Math.round((usage.tokens / usage.contextWindow) * 100));
}

export function ringTier(pct: number): RingTier {
  if (pct > 90) return "red";
  if (pct > 70) return "orange";
  if (pct > 50) return "green";
  if (pct > 30) return "blue";
  return "neutral";
}
