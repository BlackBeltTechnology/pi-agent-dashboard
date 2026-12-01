/**
 * Pure data for the shared glyph + label status-pill grammar (no React): the six
 * `ui:status-pill` states and the `{glyph, pill}` entry shape. Plugins own their
 * status tables and labels; the runtime owns the grammar and `StatusPillView`.
 * See change: add-agent-control-renderer (design D2).
 */
import type { UiStatusPillState } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/ui-primitives.js";

/** The `ui:status-pill` states; there is no `neutral`, `muted` is the quiet one. */
export const PILL_STATES = ["running", "success", "error", "info", "warn", "muted"] as const;

/** One of the six pill states (alias of the shared `UiStatusPillState`). */
export type PillState = UiStatusPillState;

/** A status table entry: an `aria-hidden` shape glyph plus the pill state. */
export interface StatusGlyphEntry {
  /** Shape glyph, `aria-hidden`; pairwise distinct inside one table. */
  glyph: string;
  /** `ui:status-pill` state. */
  pill: PillState;
}
