/**
 * Plugin-declared WS frame classification (change: decouple-browser-plugin-protocol).
 *
 * A server plugin that owns browser→server WebSocket frame types declares, for
 * each, its identity-plane scope and minimum tier. The host merges the entries
 * into its static core tables at lookup time, so core `shared`/`server` code
 * never names a plugin's private wire frames. Unregistered types stay
 * fail-closed (unclassified scope, `operate` tier).
 */
import type { Tier } from "./tiers.js";

/** Scopes a plugin may claim: `session-list` is core-only (per-item filtering lives in core). */
export type PluginWsMessageScope = "session" | "non-session";

export interface PluginWsMessageScopeEntry {
  /** The frame's `type` literal as it travels on the wire. */
  type: string;
  /** `session` = owner-equality gated on `msg.sessionId`; `non-session` = host-policy road. */
  scope: PluginWsMessageScope;
  /** Minimum tier a tiered (cookie-session) socket needs to send this frame. */
  tier: Tier;
  /** Host-policy action suffix for the `plugin:<id>:<access>` road. Default `write`. */
  access?: "read" | "write";
}

/** Declare the scope + tier of this plugin's browser→server frame types. */
export type RegisterWsMessageScopeFn = (entries: readonly PluginWsMessageScopeEntry[]) => void;
