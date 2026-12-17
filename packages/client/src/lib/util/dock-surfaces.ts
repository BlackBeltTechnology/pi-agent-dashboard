/**
 * Per-session dock surfaces: requests to show ONE row above the collapsed composer-dock summary bar.
 *
 * - Identity is `source + key`. `source` is `host:<lane>` (Preview) or `plugin:<id>`, so a plugin key
 *   never matches a host key. Each source holds at most one surface per session: a new key ends the
 *   source's previous surface, the same key replaces it in place (arrival position kept).
 * - Requests name an explicit `sessionId`; App injects the known ids (`setKnownSessions`). Unknown ids
 *   are refused, and stored records of ids that are no longer known are swept. Before App injects any
 *   ids (tests, harnesses) every non-empty id counts as known.
 * - Keys match `[A-Za-z0-9:._-]{1,64}`. A refused request does nothing and returns a no-op end.
 * - Plugins: a new key is refused within 30 s of the plugin's last accepted new key for that session
 *   (same-key updates and refusals do not count); a user close mutes the plugin for that session for
 *   10 minutes and calls its `onDismiss` once.
 * - Host lanes: a close settles the surface's declaration (`settleId`); a settled declaration never
 *   surfaces again. The last 20 settled ids are kept per session.
 * - Time limits are clamped to 5 000–60 000 ms and count only visible time: the rendering row calls
 *   `consume` while it is shown, unhovered and unfocused. `setAutoHide(false)` ignores every limit.
 * - Closes and mutes persist in ONE `localStorage` record per session under
 *   `pi-dashboard:dock-surface-dismissed:<sessionId>`; a missing or throwing store never throws (the
 *   in-memory copy keeps the close for the page). Surfaces themselves are client-only UI state.
 *
 * See change: move-canvas-server-chip-to-dock-lane (D1, D2, D3).
 */
import { useSyncExternalStore } from "react";

export const DOCK_SURFACE_DISMISSED_PREFIX = "pi-dashboard:dock-surface-dismissed:";
const SURFACE_TTL_MIN_MS = 5_000;
const SURFACE_TTL_MAX_MS = 60_000;
const PLUGIN_SURFACE_RATE_MS = 30_000;
const PLUGIN_SURFACE_MUTE_MS = 10 * 60_000;
export const SETTLED_DECLARATIONS_CAP = 20;
/** Surfaced rows shown before "+N more". */
export const SURFACE_VISIBLE_CAP = 2;
const KEY_RE = /^[A-Za-z0-9:._-]{1,64}$/;
const SOURCE_RE = /^(host|plugin):[^\s]+$/;

interface DockSurfaceAction {
  label: string;
  onActivate: () => void;
}

export interface DockSurfaceRequest {
  sessionId: string;
  /** `host:<lane>` or `plugin:<id>`. */
  source: string;
  key: string;
  title?: string;
  detail?: string;
  /** MDI path data (already validated by the runtime for plugins). */
  icon?: string;
  action?: DockSurfaceAction;
  onDismiss?: () => void;
  ttlMs?: number;
  /** Host lanes: the declaration a close settles. */
  settleId?: string;
}

export interface DockSurface extends Omit<DockSurfaceRequest, "ttlMs"> {
  /** `source|key`. */
  id: string;
  /** Arrival order (higher = newer). */
  seq: number;
  /** Clamped time limit, or `null` without one. */
  ttlMs: number | null;
  /** Remaining visible time; `null` without a limit or while auto-hide is off. */
  remainingMs: number | null;
  announced: boolean;
}

interface DismissRecord {
  settled: string[];
  mutedUntil: Record<string, number>;
}

export interface DockSurfaceStoreOptions {
  now?: () => number;
  storage?: () => Storage | undefined;
}

const NOOP_END = () => {};
const EMPTY: readonly DockSurface[] = Object.freeze([]);

/** Effective time limit: clamped to 5 000–60 000 ms; absent / non-finite → none. */
function clampSurfaceTtl(ttlMs: number | undefined): number | null {
  if (typeof ttlMs !== "number" || !Number.isFinite(ttlMs)) return null;
  return Math.min(SURFACE_TTL_MAX_MS, Math.max(SURFACE_TTL_MIN_MS, ttlMs));
}

function isValidSurfaceKey(key: unknown): key is string {
  return typeof key === "string" && KEY_RE.test(key);
}

/** The stored close record of a session; empty on absence, corruption or a throwing store. */
function loadRecord(storage: () => Storage | undefined, sessionId: string): DismissRecord {
  const rec: DismissRecord = { settled: [], mutedUntil: {} };
  try {
    const raw = storage()?.getItem(DOCK_SURFACE_DISMISSED_PREFIX + sessionId);
    const parsed = raw ? (JSON.parse(raw) as Partial<DismissRecord>) : null;
    if (Array.isArray(parsed?.settled)) rec.settled = parsed.settled.filter((s) => typeof s === "string");
    for (const [k, v] of Object.entries(parsed?.mutedUntil ?? {})) if (typeof v === "number") rec.mutedUntil[k] = v;
  } catch {
    // best-effort: corrupt or throwing storage reads as empty
  }
  return rec;
}

function pruneMutes(rec: DismissRecord, t: number): void {
  for (const [pluginId, until] of Object.entries(rec.mutedUntil)) if (until <= t) delete rec.mutedUntil[pluginId];
}

/** Remove stored close records of sessions that are no longer known (best-effort). */
function sweepStoredRecords(storage: Storage | undefined, known: ReadonlySet<string>): void {
  if (!storage) return;
  const stale: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k?.startsWith(DOCK_SURFACE_DISMISSED_PREFIX) && !known.has(k.slice(DOCK_SURFACE_DISMISSED_PREFIX.length))) stale.push(k);
  }
  for (const k of stale) storage.removeItem(k);
}

export function createDockSurfaceStore(opts: DockSurfaceStoreOptions = {}) {
  const now = opts.now ?? (() => Date.now());
  const storage = opts.storage ?? (() => globalThis.localStorage);
  const surfaces = new Map<string, DockSurface[]>();
  const snapshots = new Map<string, readonly DockSurface[]>();
  const records = new Map<string, DismissRecord>();
  const lastNewAt = new Map<string, number>();
  const listeners = new Set<() => void>();
  let known: Set<string> | null = null;
  let autoHide = true;
  let seq = 0;

  const emit = () => {
    for (const fn of listeners) fn();
  };
  const isKnown = (sessionId: string) => !!sessionId && (known === null || known.has(sessionId));

  function rebuild(sessionId: string) {
    const list = surfaces.get(sessionId);
    if (!list || list.length === 0) {
      surfaces.delete(sessionId);
      snapshots.delete(sessionId);
      return;
    }
    snapshots.set(
      sessionId,
      [...list]
        .sort((a, b) => b.seq - a.seq)
        .map((s) => (autoHide || s.remainingMs === null ? s : { ...s, remainingMs: null })),
    );
  }

  function record(sessionId: string): DismissRecord {
    let rec = records.get(sessionId);
    if (!rec) {
      rec = loadRecord(storage, sessionId);
      records.set(sessionId, rec);
    }
    pruneMutes(rec, now());
    return rec;
  }

  function persist(sessionId: string) {
    const rec = records.get(sessionId);
    if (!rec) return;
    try {
      const key = DOCK_SURFACE_DISMISSED_PREFIX + sessionId;
      if (rec.settled.length === 0 && Object.keys(rec.mutedUntil).length === 0) storage()?.removeItem(key);
      else storage()?.setItem(key, JSON.stringify(rec));
    } catch {
      // best-effort: the in-memory record keeps the close for this page
    }
  }

  function remove(sessionId: string, id: string): DockSurface | undefined {
    const list = surfaces.get(sessionId);
    const idx = list?.findIndex((s) => s.id === id) ?? -1;
    if (!list || idx < 0) return undefined;
    const [gone] = list.splice(idx, 1);
    rebuild(sessionId);
    return gone;
  }

  function isSettled(sessionId: string, declarationId: string): boolean {
    return isKnown(sessionId) && record(sessionId).settled.includes(declarationId);
  }

  function settle(sessionId: string, declarationId: string): void {
    if (!isKnown(sessionId)) return;
    const rec = record(sessionId);
    if (!rec.settled.includes(declarationId)) {
      rec.settled.push(declarationId);
      while (rec.settled.length > SETTLED_DECLARATIONS_CAP) rec.settled.shift();
      persist(sessionId);
    }
    const list = surfaces.get(sessionId) ?? [];
    let changed = false;
    for (const s of list.filter((x) => x.source.startsWith("host:") && x.settleId === declarationId)) {
      remove(sessionId, s.id);
      changed = true;
    }
    if (changed) emit();
  }

  /** Plugin gate: not muted, and a new key no sooner than 30 s after the plugin's last one. Host gate: not settled. */
  function admitted(input: DockSurfaceRequest, sameKey: boolean): boolean {
    const { sessionId, source } = input;
    if (!source.startsWith("plugin:")) return !(input.settleId && isSettled(sessionId, input.settleId));
    if (record(sessionId).mutedUntil[source.slice("plugin:".length)] !== undefined) return false;
    const last = lastNewAt.get(`${sessionId}\u0000${source}`);
    return sameKey || last === undefined || now() - last >= PLUGIN_SURFACE_RATE_MS;
  }

  /** Same key → replace in place (arrival kept); else end the source's previous surface and append. */
  function place(list: DockSurface[], current: DockSurface | undefined, sameKey: boolean, input: DockSurfaceRequest): void {
    const ttlMs = clampSurfaceTtl(input.ttlMs);
    const id = `${input.source}|${input.key}`;
    if (current && sameKey) {
      list[list.indexOf(current)] = {
        ...input,
        id,
        seq: current.seq,
        ttlMs,
        remainingMs: ttlMs === current.ttlMs ? current.remainingMs : ttlMs,
        announced: current.announced && current.title === input.title,
      };
      return;
    }
    if (current) list.splice(list.indexOf(current), 1);
    list.push({ ...input, id, seq: ++seq, ttlMs, remainingMs: ttlMs, announced: false });
    if (input.source.startsWith("plugin:")) lastNewAt.set(`${input.sessionId}\u0000${input.source}`, now());
  }

  function request(input: DockSurfaceRequest): () => void {
    const { sessionId, source, key } = input;
    if (!isKnown(sessionId) || !isValidSurfaceKey(key) || !SOURCE_RE.test(source)) return NOOP_END;
    const list = surfaces.get(sessionId) ?? [];
    const current = list.find((s) => s.source === source);
    const sameKey = current?.key === key;
    if (!admitted(input, sameKey)) return NOOP_END;
    place(list, current, sameKey, input);
    surfaces.set(sessionId, list);
    rebuild(sessionId);
    emit();
    return () => end(sessionId, source, key);
  }

  function end(sessionId: string, source: string, key: string): void {
    if (remove(sessionId, `${source}|${key}`)) emit();
  }

  /** User close: host → settle the declaration; plugin → 10-minute mute + `onDismiss` once. */
  function dismiss(sessionId: string, id: string): void {
    const gone = remove(sessionId, id);
    if (!gone) return;
    if (gone.source.startsWith("host:")) {
      if (gone.settleId) settle(sessionId, gone.settleId);
    } else {
      const pluginId = gone.source.slice("plugin:".length);
      record(sessionId).mutedUntil[pluginId] = now() + PLUGIN_SURFACE_MUTE_MS;
      persist(sessionId);
      if (gone.onDismiss) {
        try {
          gone.onDismiss();
        } catch (err) {
          console.warn(`[dock-surface] plugin ${pluginId}: onDismiss threw`, err);
        }
      }
    }
    emit();
  }

  /** Spend `ms` of visible time on a time-limited surface; ends it at zero. No-op while auto-hide is off. */
  function consume(sessionId: string, id: string, ms: number): void {
    if (!autoHide) return;
    const s = surfaces.get(sessionId)?.find((x) => x.id === id);
    if (!s || s.remainingMs === null) return;
    s.remainingMs = Math.max(0, s.remainingMs - ms);
    if (s.remainingMs === 0) remove(sessionId, id);
    else rebuild(sessionId);
    emit();
  }

  function markAnnounced(sessionId: string, id: string): void {
    const s = surfaces.get(sessionId)?.find((x) => x.id === id);
    if (!s || s.announced) return;
    s.announced = true;
    rebuild(sessionId);
  }

  function setAutoHide(on: boolean): void {
    if (autoHide === on) return;
    autoHide = on;
    for (const sessionId of surfaces.keys()) rebuild(sessionId);
    emit();
  }

  /** App-injected session ids: refuse unknown ids; sweep surfaces and stored records of the rest. */
  function setKnownSessions(ids: Iterable<string>): void {
    const next = new Set(ids);
    known = next;
    const gone = [...surfaces.keys()].filter((sessionId) => !next.has(sessionId));
    for (const sessionId of gone) {
      surfaces.delete(sessionId);
      snapshots.delete(sessionId);
    }
    for (const sessionId of [...records.keys()]) if (!next.has(sessionId)) records.delete(sessionId);
    try {
      sweepStoredRecords(storage(), next);
    } catch {
      // best-effort
    }
    if (gone.length > 0) emit();
  }

  return {
    request,
    end,
    dismiss,
    consume,
    settle,
    isSettled,
    markAnnounced,
    setAutoHide,
    setKnownSessions,
    isMuted: (sessionId: string, pluginId: string) => isKnown(sessionId) && record(sessionId).mutedUntil[pluginId] !== undefined,
    get autoHide() {
      return autoHide;
    },
    /** Active surfaces of a session, newest first (stable reference between changes). */
    list: (sessionId: string): readonly DockSurface[] => snapshots.get(sessionId) ?? EMPTY,
    subscribe(fn: () => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export type DockSurfaceStore = ReturnType<typeof createDockSurfaceStore>;

/** The app-wide store (App injects known sessions, auto-hide and wires plugin requests). */
export const dockSurfaces: DockSurfaceStore = createDockSurfaceStore();

/** Active surfaces of `sessionId`, newest first. */
export function useDockSurfaces(sessionId: string, store: DockSurfaceStore = dockSurfaces): readonly DockSurface[] {
  return useSyncExternalStore(store.subscribe, () => store.list(sessionId));
}

/** Whether a declaration is settled (re-read on every store change). */
export function useSurfaceSettled(sessionId: string, declarationId: string | null, store: DockSurfaceStore = dockSurfaces): boolean {
  return useSyncExternalStore(store.subscribe, () => (declarationId ? store.isSettled(sessionId, declarationId) : false));
}

/**
 * The host's plugin entry point (`PluginContextProvider requestSurface`): the runtime has already
 * bound `pluginId` from the calling contribution and sanitized the input.
 */
export function requestPluginDockSurface(
  pluginId: string,
  input: Omit<DockSurfaceRequest, "source" | "settleId">,
): () => void {
  return dockSurfaces.request({ ...input, source: `plugin:${pluginId}` });
}

// Test-only seam: an E2E sets `window.__piDockSurfaceTestHook = true` (init script) before the app
// loads to get `window.__piDockSurfaces.request(pluginId, input)`, the same path `useDockSurface`
// takes. Off unless opted in. Same convention as `__piCopyTimingEnabled`.
if (typeof window !== "undefined") {
  const w = window as unknown as { __piDockSurfaceTestHook?: boolean; __piDockSurfaces?: { request: typeof requestPluginDockSurface } };
  if (w.__piDockSurfaceTestHook === true) w.__piDockSurfaces = { request: requestPluginDockSurface };
}
