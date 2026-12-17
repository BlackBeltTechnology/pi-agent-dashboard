/**
 * Plugin dock surfaces — input types and the untrusted-input sanitizer behind `useDockSurface()`.
 *
 * A plugin asks the host to show ONE row above the collapsed composer-dock summary bar of an
 * explicitly named session. Everything a plugin passes is untrusted:
 * - text is plain (rendered as React text by the host) and capped: title 80, detail 120, action
 *   label 24 characters, each cut with `…`;
 * - `icon` must be MDI path data (`M…`, path-command characters only, ≤ 4096 chars), else dropped so
 *   the host shows its generic icon;
 * - `action.onActivate` and `onDismiss` are wrapped: a throw is caught and `console.warn`ed naming the
 *   plugin, so the dock keeps working.
 *
 * Session / key validation, the per-plugin rate limit and the close mute live in the host store.
 * See change: move-canvas-server-chip-to-dock-lane (D1, D7).
 */

/** One action button on a surfaced row. */
export interface DockSurfaceAction {
  label: string;
  onActivate: () => void;
}

/** What a plugin passes to the function returned by `useDockSurface()`. */
export interface DockSurfaceInput {
  /** The session whose dock shows the row (must be in the dashboard's session list). */
  sessionId: string;
  /** Plugin-scoped key, `[A-Za-z0-9:._-]{1,64}`; the same key replaces the plugin's row in place. */
  key: string;
  title: string;
  /** Secondary text. */
  detail?: string;
  /** MDI path data (e.g. `mdiRobotOutline` from `@mdi/js`). */
  icon?: string;
  action?: DockSurfaceAction;
  /** Called once when the user closes the row (the plugin is then muted for that session for 10 minutes). */
  onDismiss?: () => void;
  /** Time limit in ms, clamped by the host to 5 000–60 000; ignored while "Auto-hide surfaced rows" is off. */
  ttlMs?: number;
}

/** Ends the surface. Always callable (a no-op for a refused request). */
export type DockSurfaceEnd = () => void;

/** Requests a surface; returns the function that ends it. */
export type RequestDockSurface = (input: DockSurfaceInput) => DockSurfaceEnd;

/** Host side: the runtime binds the calling plugin's id. Internal (wired by the shell). */
export type HostRequestDockSurface = (pluginId: string, input: DockSurfaceInput) => DockSurfaceEnd;

const DOCK_SURFACE_TITLE_MAX = 80;
const DOCK_SURFACE_DETAIL_MAX = 120;
const DOCK_SURFACE_ACTION_MAX = 24;
const ICON_MAX = 4096;
const PATH_DATA_RE = /^[Mm][0-9MmLlHhVvCcSsQqTtAaZzEe.,+\-\s]*$/;

export const noopDockSurfaceEnd: DockSurfaceEnd = () => {};

/** Plain text capped at `max` characters, the last one an ellipsis when cut. */
function capSurfaceText(text: unknown, max: number): string {
  const s = typeof text === "string" ? text : String(text ?? "");
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** True for MDI-style SVG path data; anything else falls back to the host's generic icon. */
function isSurfaceIconPath(icon: unknown): icon is string {
  return typeof icon === "string" && icon.length <= ICON_MAX && PATH_DATA_RE.test(icon);
}

function guard(pluginId: string, what: string, fn: () => void): () => void {
  return () => {
    try {
      fn();
    } catch (err) {
      console.warn(`[dock-surface] plugin ${pluginId}: ${what} threw`, err);
    }
  };
}

/** A fresh, sanitized copy of a plugin's request (unknown fields dropped). */
export function sanitizeDockSurfaceInput(pluginId: string, input: DockSurfaceInput): DockSurfaceInput {
  const out: DockSurfaceInput = {
    sessionId: String(input.sessionId ?? ""),
    key: String(input.key ?? ""),
    title: capSurfaceText(input.title, DOCK_SURFACE_TITLE_MAX),
  };
  if (input.detail !== undefined && input.detail !== null) out.detail = capSurfaceText(input.detail, DOCK_SURFACE_DETAIL_MAX);
  if (isSurfaceIconPath(input.icon)) out.icon = input.icon;
  const action = input.action;
  const sanitized: Partial<DockSurfaceInput> =
    action && typeof action.onActivate === "function"
      ? { action: { label: capSurfaceText(action.label, DOCK_SURFACE_ACTION_MAX), onActivate: guard(pluginId, "action", action.onActivate) } }
      : {};
  Object.assign(out, sanitized);
  if (typeof input.onDismiss === "function") out.onDismiss = guard(pluginId, "onDismiss", input.onDismiss);
  if (typeof input.ttlMs === "number") out.ttlMs = input.ttlMs;
  return out;
}
