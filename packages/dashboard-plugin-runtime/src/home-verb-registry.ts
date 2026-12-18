/**
 * Home-frame verb handler registry (change: extract-roles-from-core, design
 * D10). A plugin client registers the handler for a home-frame verb it owns
 * (e.g. the roles plugin's `applyRolePreset`): its payload validator, the
 * trust tiers allowed to reach it, and the action. Core's `HomeFrame` keeps
 * the generic gates (source, envelope, size) and, for a verb with a registered
 * handler, enforces the handler's tiers BEFORE validation and dispatch. One
 * handler per verb (a second plugin is refused with one log line naming both;
 * the owning plugin may re-register).
 *
 * Module-level, like the slot-claims store: meaningful while host and plugin
 * client entries share ONE `dashboard-plugin-runtime` instance.
 */
import { HOME_FRAME_VERBS, type HomeRejectReason, type HomeTier } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";;

export type HomeVerbValidation<T> = { ok: true; value: T } | { ok: false; reason: HomeRejectReason };

/** What `HomeFrame` hands a handler. */
export interface HomeVerbContext {
  /** Marker directory of the frame. */
  dir: string;
  tier: HomeTier;
  /** App navigation (the handler owns which route it opens). */
  navigate(to: string): void;
}

export interface HomeVerbHandler<T = unknown> {
  verb: string;
  /** Trust tiers allowed to reach this handler (enforced by the host before `validate`). */
  tiers: readonly HomeTier[];
  /** Payload validator (the handler owns its schema). */
  validate(payload: unknown): HomeVerbValidation<T>;
  handle(value: T, ctx: HomeVerbContext): void;
}

const handlers = new Map<string, { pluginId: string; handler: HomeVerbHandler<unknown> }>();
/** Enabled plugin ids (`null` = no filter). A disabled plugin's handler is not dispatched to. */
let enabledSet: ReadonlySet<string> | null = null;

/**
 * Replace the enabled-plugins set (the shell calls it next to
 * `setSessionReducerEnabledSet` with the SAME set). `null` deactivates the filter.
 */
export function setHomeVerbEnabledSet(ids: ReadonlySet<string> | null): void {
  enabledSet = ids;
}

/** Register `handler` for its verb on behalf of `pluginId`. Returns false when refused. */
/**
 * Core verbs the host serves with its own tier gate. The registry is consulted
 * BEFORE them, so a plugin handler would replace that gate (e.g. an `other`
 * frame's `spawn` without the confirmation): reserved — every core verb.
 * `applyRolePreset` is plugin-owned (design D10) and no longer a core verb
 * since P7, so it needs no exception. See change: extract-roles-from-core (6.5, 7.3).
 */
const RESERVED_VERBS: ReadonlySet<string> = new Set(HOME_FRAME_VERBS);

export function registerHomeVerbHandler<T>(pluginId: string, handler: HomeVerbHandler<T>): boolean {
  if (RESERVED_VERBS.has(handler.verb)) {
    console.warn(`[home-verbs] refused handler for core verb "${handler.verb}" from plugin "${pluginId}"`);
    return false;
  }
  const held = handlers.get(handler.verb);
  if (held && held.pluginId !== pluginId) {
    console.warn(
      `[home-verbs] refused handler for verb "${handler.verb}" from plugin "${pluginId}": already provided by plugin "${held.pluginId}"`,
    );
    return false;
  }
  handlers.set(handler.verb, { pluginId, handler });
  return true;
}

/** Drop the handler `pluginId` owns for `verb` (plugin disabled). */
export function unregisterHomeVerbHandler(pluginId: string, verb: string): void {
  if (handlers.get(verb)?.pluginId === pluginId) handlers.delete(verb);
}

/** The registered handler for `verb`, if any (read per message — no capture). */
export function getHomeVerbHandler(verb: string): HomeVerbHandler<unknown> | undefined {
  const held = handlers.get(verb);
  if (!held || (enabledSet !== null && !enabledSet.has(held.pluginId))) return undefined;
  return held.handler;
}

/** Test-only: drop every handler. */
export function __resetHomeVerbHandlersForTests(): void {
  handlers.clear();
  enabledSet = null;
}
