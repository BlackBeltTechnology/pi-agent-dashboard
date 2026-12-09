/**
 * In-memory provider catalogues, one per bridge connection (pi process).
 *
 * Each pi process pushes a `providers_list` over WS, derived from its
 * `ModelRegistry`. Processes in different folders can register different
 * providers (project packages, folder extensions), so a push replaces only
 * the pushing connection's entry; a disconnect drops it (the reconnect state
 * sync restores it). Reads merge every held entry, the most recent push
 * winning per provider id. `GET /api/provider-auth/status` reads
 * `getLatestCatalogue()`.
 *
 * Each entry also keeps the session's folder and its latest `models_list`, so
 * a provider only a session reports can be listed with its folder and models.
 *
 * See changes: replace-hardcoded-provider-lists,
 *              simplify-model-selection-channels,
 *              package-registered-provider-loading (D6).
 */
import type { ModelInfo, ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";

interface CatalogueEntry {
  providers: ProviderInfo[];
  cwd?: string;
  models: ModelInfo[];
}

/** One merged catalogue id with the connection whose push describes it. */
export interface CatalogueReport {
  info: ProviderInfo;
  sessionId: string;
  cwd?: string;
  /** Models the reporting session's latest `models_list` lists for this provider. */
  models: ModelInfo[];
}

/** Insertion order = push order (a push re-inserts), so later entries win on merge. */
const entries = new Map<string, CatalogueEntry>();
/** Latest `models_list` per session, kept until its catalogue entry exists. */
const pendingModels = new Map<string, ModelInfo[]>();
/** Sessions whose empty push was already logged (once per session). */
const loggedEmpty = new Set<string>();
const listeners = new Set<() => void>();

function changed(): void {
  for (const l of listeners) {
    try {
      l();
    } catch (err) {
      console.warn(`[provider-catalogue] change listener failed: ${(err as Error).message}`);
    }
  }
}

/** Subscribe to held-catalogue changes (push, models, drop). Returns an unsubscribe. */
export function onCatalogueChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Replace this connection's catalogue. Called from event-wiring.ts on every
 * `providers_list` arrival with the session's folder; `connected` (when given)
 * drops entries of sessions no longer connected (a pi process that switched
 * session keeps one entry).
 *
 * An EMPTY push is ignored: the bridge sends `[]` while it has not yet captured
 * a ModelRegistry, and storing it would mark the catalogue ready and mask the
 * runtime fallback. The previous entry (if any) is kept.
 * See change: fix-provider-catalogue-first-run (D2).
 */
export function setCatalogueForSession(
  sessionId: string,
  providers: ProviderInfo[],
  meta: { cwd?: string; connected?: readonly string[] } = {},
): void {
  if (providers.length === 0) {
    if (!loggedEmpty.has(sessionId)) {
      loggedEmpty.add(sessionId);
      console.debug(`[provider-catalogue] ignoring empty providers_list from session ${sessionId}`);
    }
    return;
  }
  if (meta.connected) {
    const live = new Set(meta.connected);
    for (const sid of [...entries.keys()]) if (sid !== sessionId && !live.has(sid)) entries.delete(sid);
  }
  const models = entries.get(sessionId)?.models ?? pendingModels.get(sessionId) ?? [];
  pendingModels.delete(sessionId);
  entries.delete(sessionId);
  entries.set(sessionId, { providers, ...(meta.cwd ? { cwd: meta.cwd } : {}), models });
  changed();
}

/** Record a session's latest `models_list` (the models a folder provider lists). */
export function setModelsForSession(sessionId: string, models: ModelInfo[]): void {
  const entry = entries.get(sessionId);
  if (!entry) {
    pendingModels.set(sessionId, models);
    return;
  }
  entry.models = models;
  changed();
}

/**
 * A bridge disconnected: drop its entry. When no bridge stays connected every
 * entry is dropped, so `isCatalogueReady()` turns false only when the LAST
 * bridge disconnects. See change: redesign-providers-settings-page (D5).
 */
export function dropCatalogueForSession(sessionId: string, remainingConnected: readonly string[]): void {
  pendingModels.delete(sessionId);
  if (remainingConnected.length === 0) {
    invalidateCatalogue();
    return;
  }
  if (entries.delete(sessionId)) changed();
}

/** Every held catalogue id, the most recent push winning per id. */
export function getCatalogueReports(): CatalogueReport[] {
  const out = new Map<string, CatalogueReport>();
  for (const [sessionId, e] of entries) {
    for (const info of e.providers) {
      out.set(info.id, {
        info,
        sessionId,
        ...(e.cwd ? { cwd: e.cwd } : {}),
        models: e.models.filter((m) => m.provider === info.id),
      });
    }
  }
  return [...out.values()];
}

/**
 * Merged catalogue across held connections. Returns [] when no bridge has
 * pushed — callers treat that as "waiting for pi" and may issue a
 * `request_providers` nudge.
 */
export function getLatestCatalogue(): ProviderInfo[] {
  return getCatalogueReports().map((r) => r.info);
}

/**
 * D5 — catalogue availability: `true` iff a catalogue push is held. `false`
 * means "no bridge has pushed since server start" OR "the last bridge
 * disconnected" — never "nothing configured".
 * See change: redesign-providers-settings-page (D5).
 */
export function isCatalogueReady(): boolean {
  return entries.size > 0;
}

/** Drop every held entry. Api-key rows fall back to the runtime catalogue; stored credentials are untouched. */
export function invalidateCatalogue(): void {
  const had = entries.size > 0;
  entries.clear();
  pendingModels.clear();
  if (had) changed();
}

/** Test-only: reset all cached state (subscribed listeners stay). */
export function _resetForTests(): void {
  entries.clear();
  pendingModels.clear();
  loggedEmpty.clear();
}
